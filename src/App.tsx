import { useEffect, useState } from "react";

import { getDatabaseInfo, type DatabaseInfo } from "@/lib/api/database";

type DatabaseState =
  | { status: "loading" }
  | { status: "ready"; info: DatabaseInfo }
  | { status: "error"; message: string };

function App() {
  const [database, setDatabase] = useState<DatabaseState>({ status: "loading" });

  useEffect(() => {
    getDatabaseInfo()
      .then((info) => setDatabase({ status: "ready", info }))
      .catch((error: unknown) => setDatabase({ status: "error", message: String(error) }));
  }, []);

  return (
    <main className="flex h-screen flex-col items-center justify-center gap-2">
      <h1 className="text-2xl font-semibold">Local PDF Reader</h1>
      {database.status === "loading" && <p className="text-muted-foreground text-sm">Opening library…</p>}
      {database.status === "ready" && (
        <p className="text-muted-foreground text-sm">Library ready (schema v{database.info.schemaVersion})</p>
      )}
      {database.status === "error" && <p className="text-destructive text-sm">{database.message}</p>}
    </main>
  );
}

export default App;
