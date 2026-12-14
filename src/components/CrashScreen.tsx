import { Component } from "react";

type Props = { children: React.ReactNode };
type State = { error: unknown };

/**
 * Shown instead of an empty white window when drawing the app fails: what went wrong, and a way
 * back. React only offers this through a class.
 */
export class CrashScreen extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    return (
      <div role="alert" className="flex h-screen flex-col items-center justify-center gap-3 p-8 text-sm">
        <p className="font-semibold">画面を表示できませんでした</p>
        <p className="text-muted-foreground">読み込み直すと直ることがあります。本やメモのデータは消えていません。</p>
        <button type="button" className="rounded-md border px-3 py-1.5" onClick={() => window.location.reload()}>
          読み込み直す
        </button>
        <pre className="text-muted-foreground max-w-full overflow-auto text-xs">
          {error instanceof Error ? error.message : String(error)}
        </pre>
      </div>
    );
  }
}
