import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** A failed chunk download (often an older tab after a deploy) shows up as one of these. */
function isChunkLoadError(error: unknown): boolean {
  return error instanceof Error && /dynamically imported module|Importing a module script failed|error loading dynamically|Loading chunk/i.test(error.message);
}

/**
 * Keeps one screen's crash from blanking the whole app: the navigation stays usable and the user can reload. The
 * parent remounts it on every route change (key = path), so moving to another screen clears the error.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Screen failed to render", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stale = isChunkLoadError(error);
    return (
      <Empty role="alert">
        <EmptyHeader>
          <EmptyTitle>{stale ? "Verba was updated" : "This screen hit a problem"}</EmptyTitle>
          <EmptyDescription>
            {stale ? "Reload to get the latest version. Your history and saved phrases stay on this device." : "Reload the page to try again. Your history and saved phrases are safe."}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => window.location.reload()}>Reload</Button>
        </EmptyContent>
      </Empty>
    );
  }
}
