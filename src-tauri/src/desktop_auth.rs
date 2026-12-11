//! Sign-in in the system browser (RFC 8252 loopback redirect). The hosted web app asks for a listener on 127.0.0.1 at
//! a random port; the Verba web page in the browser, signed in and confirmed by the user, sends the browser to
//! `GET /callback?code=…&state=…` there. The one-time code goes back to the web app as the `desktop-auth` event; only
//! the web app holds the PKCE verifier that can trade it for a session. Codes are never logged.

use serde::Serialize;
use std::io::{Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

const EVENT: &str = "desktop-auth";
const WAIT: Duration = Duration::from_mins(5);
const POLL: Duration = Duration::from_millis(100);
/// A browser may open a connection and send nothing (a preconnect): it must not hold up the real request for long.
const READ_TIMEOUT: Duration = Duration::from_secs(2);
const MAX_HEAD_BYTES: usize = 8 * 1024;
const MAX_CODE_LEN: usize = 512;
const PORT_ERROR: &str = "couldn't open a local port";

/// The cancel flag of the running listener, if any: one sign-in at a time.
#[derive(Default)]
pub struct Listener(Mutex<Option<Arc<AtomicBool>>>);

impl Listener {
    /// Stops the running listener (if any) and remembers `next` as the running one.
    fn replace(&self, next: Option<Arc<AtomicBool>>) {
        // A poisoned lock only means another thread panicked while swapping a flag; the flag itself is still valid.
        let mut current = self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(previous) = std::mem::replace(&mut *current, next) {
            previous.store(true, Ordering::SeqCst);
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Callback {
    Code(String),
    StateMismatch,
    BadRequest,
    NotFound,
}

/// The event payload, `{state, code}` or `{state, error}`: the state lets the web app ignore an older attempt.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(untagged)]
enum Outcome {
    Code { state: String, code: String },
    Error { state: String, error: &'static str },
}

fn url_safe(value: &str, extra: &[u8]) -> bool {
    value.bytes().all(|b| b.is_ascii_alphanumeric() || extra.contains(&b))
}

fn valid_state(state: &str) -> bool {
    (16..=128).contains(&state.len()) && url_safe(state, b"-_")
}

fn valid_code(code: &str) -> bool {
    (1..=MAX_CODE_LEN).contains(&code.len()) && url_safe(code, b"-_.~")
}

/// Reads the request line of a request head: only `GET /callback?…` with this attempt's state carries a code.
fn parse_callback(head: &str, expected_state: &str) -> Callback {
    let mut parts = head.lines().next().unwrap_or_default().split(' ');
    let (method, target) = (parts.next().unwrap_or_default(), parts.next().unwrap_or_default());
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    if method != "GET" || path != "/callback" {
        return Callback::NotFound;
    }
    let (mut code, mut state) = (None, None);
    for pair in query.split('&') {
        // A repeated parameter is ambiguous: refuse rather than guess which one counts.
        let repeated = match pair.split_once('=') {
            Some(("code", value)) => code.replace(value).is_some(),
            Some(("state", value)) => state.replace(value).is_some(),
            _ => false,
        };
        if repeated {
            return Callback::BadRequest;
        }
    }
    if state != Some(expected_state) {
        return Callback::StateMismatch;
    }
    match code {
        Some(code) if valid_code(code) => Callback::Code(code.to_owned()),
        _ => Callback::BadRequest,
    }
}

/// The request head (up to the blank line), or None when the client sends nothing usable within `READ_TIMEOUT` in
/// total (a per-read timeout alone would let a client that sends a byte now and then hold the listener).
fn read_head(stream: &mut TcpStream) -> Option<String> {
    let give_up = Instant::now() + READ_TIMEOUT;
    stream.set_nonblocking(false).ok()?;
    let mut head = Vec::new();
    let mut chunk = [0u8; 1024];
    while !head.windows(4).any(|window| window == b"\r\n\r\n") {
        let left = give_up.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return None;
        }
        stream.set_read_timeout(Some(left)).ok()?;
        let read = stream.read(&mut chunk).ok()?;
        if read == 0 || head.len() + read > MAX_HEAD_BYTES {
            return None;
        }
        head.extend_from_slice(&chunk[..read]);
    }
    String::from_utf8(head).ok()
}

/// A small page in Verba's colours; nothing is loaded from anywhere.
macro_rules! page {
    ($title:literal, $text:literal) => {
        concat!(
            "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">",
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>",
            $title,
            " · Verba</title><style>",
            ":root{color-scheme:light dark;--bg:#fff;--card:#fff;--ink:#000;--muted:#4d4d4d;--line:#000;--shadow:#000}",
            "@media (prefers-color-scheme:dark){:root{--bg:#0b0b0b;--card:#161616;--ink:#fafafa;--muted:#a3a3a3;--line:#e5e5e5;--shadow:#3a3a3a}}",
            "body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);",
            "font:16px/1.5 Lato,\"Segoe UI\",system-ui,sans-serif;padding:16px;box-sizing:border-box}",
            "main{max-width:448px;width:100%;background:var(--card);border:2px solid var(--line);border-radius:12px;",
            "box-shadow:4px 4px 0 var(--shadow);padding:32px;box-sizing:border-box}",
            "p.tag{margin:0 0 8px;font-size:11px;font-weight:900;letter-spacing:.14em;text-transform:uppercase;color:#da291c}",
            "h1{margin:0;font-size:1.75rem;line-height:1.2;font-weight:900;letter-spacing:-.02em}",
            "p{margin:8px 0 0;color:var(--muted)}",
            "</style></head><body><main><p class=\"tag\">Verba</p><h1>",
            $title,
            "</h1><p>",
            $text,
            "</p></main></body></html>"
        )
    };
}

const SIGNED_IN_PAGE: &str = page!("You're signed in", "You can close this tab and return to Verba.");
const FAILED_PAGE: &str = page!("Sign-in didn't finish", "Close this tab and try again in Verba.");
const NOT_FOUND_PAGE: &str = page!("Not found", "This address belongs to Verba's sign-in. Close this tab.");

fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\n\
         Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\nCache-Control: no-store\r\n\
         Referrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    // Best effort: the browser may already have gone; the outcome reaches the app either way.
    let _ = stream.write_all(response.as_bytes()).and_then(|()| stream.flush());
    let _ = stream.shutdown(Shutdown::Write);
}

/// Waits for the callback until `deadline` or until cancelled; any other request gets a 404 and the wait goes on.
fn serve(socket: &TcpListener, state: &str, cancel: &AtomicBool, deadline: Instant) -> Outcome {
    let failed = |error| Outcome::Error { state: state.to_owned(), error };
    while Instant::now() < deadline {
        if cancel.load(Ordering::SeqCst) {
            return failed("cancelled");
        }
        let Ok((mut stream, _)) = socket.accept() else {
            // WouldBlock (nobody yet) or a transient accept error: look again shortly.
            thread::sleep(POLL);
            continue;
        };
        let Some(head) = read_head(&mut stream) else { continue };
        match parse_callback(&head, state) {
            Callback::Code(code) => {
                respond(&mut stream, "200 OK", SIGNED_IN_PAGE);
                return Outcome::Code { state: state.to_owned(), code };
            }
            Callback::BadRequest => {
                respond(&mut stream, "400 Bad Request", FAILED_PAGE);
                return failed("bad_request");
            }
            // Any web page or program on this PC can reach the port: without this attempt's state a request is not
            // the browser hand-off and must not end the wait (it would let anyone cancel a sign-in).
            Callback::StateMismatch | Callback::NotFound => respond(&mut stream, "404 Not Found", NOT_FOUND_PAGE),
        }
    }
    failed("timeout")
}

/// Starts listening on 127.0.0.1 at a free port for this attempt's callback (stopping an earlier one) and returns the port.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri hands commands their arguments and state by value
pub fn desktop_auth_listen(app: AppHandle, listener: State<'_, Listener>, state: String) -> Result<u16, String> {
    if !valid_state(&state) {
        return Err("invalid state".into());
    }
    let socket = TcpListener::bind(("127.0.0.1", 0)).map_err(|_| PORT_ERROR.to_owned())?;
    socket.set_nonblocking(true).map_err(|_| PORT_ERROR.to_owned())?;
    let port = socket.local_addr().map_err(|_| PORT_ERROR.to_owned())?.port();
    let cancel = Arc::new(AtomicBool::new(false));
    listener.replace(Some(Arc::clone(&cancel)));
    thread::spawn(move || {
        let outcome = serve(&socket, &state, &cancel, Instant::now() + WAIT);
        if let (Outcome::Code { .. }, Some(window)) = (&outcome, app.get_webview_window("main")) {
            // Back to Verba from the browser (Windows may only flash the taskbar button instead).
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
        // Fails only when the webview is gone (the app is closing): there is no one left to tell.
        let _ = app.emit(EVENT, outcome);
    });
    Ok(port)
}

/// Stops the running listener; its attempt then ends with `cancelled`.
#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri hands commands their state by value
pub fn desktop_auth_cancel(listener: State<'_, Listener>) {
    listener.replace(None);
}

#[cfg(test)]
mod tests {
    use super::*;

    const STATE: &str = "state_0123456789-abc";

    fn request(target: &str) -> String {
        format!("GET {target} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
    }

    #[test]
    fn reads_the_code_of_this_attempt_only() {
        let ok = request(&format!("/callback?code=abc-DEF_1.2~3&state={STATE}"));
        assert_eq!(parse_callback(&ok, STATE), Callback::Code("abc-DEF_1.2~3".into()));
        let swapped = request(&format!("/callback?state={STATE}&code=xyz&extra=1"));
        assert_eq!(parse_callback(&swapped, STATE), Callback::Code("xyz".into()));
        let other = request("/callback?code=abc&state=another-state-000000");
        assert_eq!(parse_callback(&other, STATE), Callback::StateMismatch);
        assert_eq!(parse_callback(&request("/callback?code=abc"), STATE), Callback::StateMismatch);
    }

    #[test]
    fn refuses_missing_odd_or_repeated_codes() {
        for target in [
            format!("/callback?state={STATE}"),
            format!("/callback?code=&state={STATE}"),
            format!("/callback?code=%3Cscript%3E&state={STATE}"),
            format!("/callback?code=a+b&state={STATE}"),
            format!("/callback?code={}&state={STATE}", "a".repeat(MAX_CODE_LEN + 1)),
            format!("/callback?code=a&code=b&state={STATE}"),
            format!("/callback?code=a&state={STATE}&state={STATE}"),
        ] {
            assert_eq!(parse_callback(&request(&target), STATE), Callback::BadRequest, "{target}");
        }
    }

    #[test]
    fn treats_everything_else_as_not_found() {
        let post = format!("POST /callback?code=abc&state={STATE} HTTP/1.1\r\n\r\n");
        assert_eq!(parse_callback(&post, STATE), Callback::NotFound);
        for target in ["/favicon.ico", "/", "/callback/x?code=a", "/Callback?code=a"] {
            assert_eq!(parse_callback(&request(target), STATE), Callback::NotFound, "{target}");
        }
        assert_eq!(parse_callback("", STATE), Callback::NotFound);
        assert_eq!(parse_callback("garbage", STATE), Callback::NotFound);
    }

    #[test]
    fn accepts_only_server_shaped_states() {
        assert!(valid_state(STATE));
        assert!(valid_state(&"s".repeat(128)));
        assert!(!valid_state(&"s".repeat(15)));
        assert!(!valid_state(&"s".repeat(129)));
        assert!(!valid_state("state.with.dots.inside"));
    }

    #[test]
    fn serializes_the_event_payloads_the_web_app_reads() {
        let code = Outcome::Code { state: "s".into(), code: "c".into() };
        let error = Outcome::Error { state: "s".into(), error: "timeout" };
        assert_eq!(serde_json::to_string(&code).expect("json"), r#"{"state":"s","code":"c"}"#);
        assert_eq!(serde_json::to_string(&error).expect("json"), r#"{"state":"s","error":"timeout"}"#);
    }

    /// The listener's answer, or "" when none comes within 10 s (a failing test must not hang).
    fn send(port: u16, raw: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect");
        stream.set_read_timeout(Some(Duration::from_secs(10))).expect("timeout");
        stream.write_all(raw.as_bytes()).expect("write");
        let mut answer = String::new();
        let _ = stream.read_to_string(&mut answer);
        answer
    }

    fn listening() -> (TcpListener, u16) {
        let socket = TcpListener::bind(("127.0.0.1", 0)).expect("bind");
        socket.set_nonblocking(true).expect("nonblocking");
        let port = socket.local_addr().expect("addr").port();
        (socket, port)
    }

    #[test]
    fn answers_other_paths_with_404_and_keeps_waiting_for_the_callback() {
        let (socket, port) = listening();
        let cancel = AtomicBool::new(false);
        let client = thread::spawn(move || {
            let not_found = send(port, &request("/favicon.ico"));
            let signed_in = send(port, &request(&format!("/callback?code=one-time&state={STATE}")));
            (not_found, signed_in)
        });
        let outcome = serve(&socket, STATE, &cancel, Instant::now() + Duration::from_secs(10));
        let (not_found, signed_in) = client.join().expect("client");
        assert_eq!(outcome, Outcome::Code { state: STATE.into(), code: "one-time".into() });
        assert!(not_found.starts_with("HTTP/1.1 404 Not Found\r\n"), "{not_found}");
        assert!(signed_in.starts_with("HTTP/1.1 200 OK\r\n"), "{signed_in}");
        assert!(signed_in.contains("Content-Security-Policy: default-src 'none'"));
        assert!(signed_in.contains("You can close this tab and return to Verba."));
        assert!(!signed_in.contains("one-time"), "the code is never echoed");
    }

    #[test]
    fn a_foreign_state_cannot_end_the_wait() {
        // Any web page or program on this PC can reach the port; only the real browser hand-off has the state.
        let (socket, port) = listening();
        let cancel = AtomicBool::new(false);
        let client = thread::spawn(move || {
            let foreign = send(port, &request("/callback?code=x&state=someone-elses-state"));
            send(port, &request(&format!("/callback?code=real&state={STATE}")));
            foreign
        });
        let outcome = serve(&socket, STATE, &cancel, Instant::now() + Duration::from_secs(10));
        assert!(client.join().expect("client").starts_with("HTTP/1.1 404 Not Found\r\n"));
        assert_eq!(outcome, Outcome::Code { state: STATE.into(), code: "real".into() });
    }

    #[test]
    fn a_slow_client_cannot_hold_the_listener() {
        let (socket, port) = listening();
        let cancel = AtomicBool::new(false);
        // Connects first and dribbles a request that never ends, one byte every half second for 8 s.
        let mut slow = TcpStream::connect(("127.0.0.1", port)).expect("connect");
        let dribble = thread::spawn(move || {
            for _ in 0..16 {
                if slow.write_all(b"a").is_err() {
                    break;
                }
                thread::sleep(Duration::from_millis(500));
            }
        });
        let client = thread::spawn(move || {
            thread::sleep(Duration::from_millis(200));
            let started = Instant::now();
            let answer = send(port, &request(&format!("/callback?code=real&state={STATE}")));
            (answer, started.elapsed())
        });
        let outcome = serve(&socket, STATE, &cancel, Instant::now() + Duration::from_secs(20));
        let (answer, waited) = client.join().expect("client");
        dribble.join().expect("dribble");
        assert_eq!(outcome, Outcome::Code { state: STATE.into(), code: "real".into() });
        assert!(answer.starts_with("HTTP/1.1 200 OK\r\n"));
        assert!(waited < READ_TIMEOUT + Duration::from_secs(2), "waited {waited:?}");
    }

    #[test]
    fn ends_on_cancel_and_on_timeout() {
        let cancel = AtomicBool::new(false);
        let (socket, _) = listening();
        let cancelled = AtomicBool::new(true);
        let outcome = serve(&socket, STATE, &cancelled, Instant::now() + Duration::from_secs(10));
        assert_eq!(outcome, Outcome::Error { state: STATE.into(), error: "cancelled" });
        let outcome = serve(&socket, STATE, &cancel, Instant::now());
        assert_eq!(outcome, Outcome::Error { state: STATE.into(), error: "timeout" });
    }

    #[test]
    fn a_new_listener_cancels_the_previous_one() {
        let listener = Listener::default();
        let first = Arc::new(AtomicBool::new(false));
        listener.replace(Some(Arc::clone(&first)));
        let second = Arc::new(AtomicBool::new(false));
        listener.replace(Some(Arc::clone(&second)));
        assert!(first.load(Ordering::SeqCst));
        assert!(!second.load(Ordering::SeqCst));
        listener.replace(None);
        assert!(second.load(Ordering::SeqCst));
    }
}
