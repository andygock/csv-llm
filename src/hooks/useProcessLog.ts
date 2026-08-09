import { useCallback, useState } from "react";
import type { ProcessLog } from "../types";

const RECENT_LOG_LIMIT = 300;
const formatNow = () => new Date().toLocaleTimeString();
const toLogId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** Maintain a bounded newest-first process log without coupling it to run state. */
export function useProcessLog() {
  const [logs, setLogs] = useState<ProcessLog[]>([]);

  const addLog = useCallback(
    (message: string, level: ProcessLog["level"] = "info") => {
      setLogs((current) => [
        { id: toLogId(), at: formatNow(), level, message },
        ...current.slice(0, RECENT_LOG_LIMIT - 1),
      ]);
    },
    [],
  );

  const clearLogs = useCallback(() => setLogs([]), []);
  return { logs, addLog, clearLogs };
}
