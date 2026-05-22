import { useMemo } from "react";
import { HelpDialog } from "./HelpDialog";
import { StatPill } from "./StatPill";
import { StatPillRow } from "./StatPillRow";
import type { ProcessingTokenStats } from "../types";
import styles from "./StatsPanel.module.css";

type TokenSummary = {
  usedRowsWithUsage: number;
  avgTokensPerRow: number;
  minTokensPerRow: number;
  maxTokensPerRow: number;
  usedRowsWithDurations: number;
  avgDurationMs: number;
  minDurationMs: number;
  maxDurationMs: number;
};

type StatsPanelProps = {
  tokenStats: ProcessingTokenStats;
};

const statsHelp = (
  <ul>
    <li>
      <code>total tokens</code> = all prompt plus completion tokens
    </li>
    <li>
      <code>input tokens</code> = tokens sent to the model
    </li>
    <li>
      <code>output tokens</code> = tokens returned by the model
    </li>
    <li>
      <code>cached tokens</code> = reused input tokens reported by the
      Responses API
    </li>
    <li>
      <code>rows with usage</code> = rows that produced token or byte stats
    </li>
    <li>
      <code>tokens/row</code> = average tokens per processed row
    </li>
    <li>
      <code>token min/max</code> = smallest and largest per-row token count
    </li>
    <li>
      <code>input bytes</code> = bytes read by the app
    </li>
    <li>
      <code>output bytes</code> = bytes written by the app
    </li>
    <li>
      <code>total ms</code> = total run duration in milliseconds
    </li>
    <li>
      <code>ms/row</code> = average milliseconds per row
    </li>
    <li>
      <code>duration min/max</code> = shortest and longest row times
    </li>
  </ul>
);

export function StatsPanel({ tokenStats }: StatsPanelProps) {
  const summary = useMemo<TokenSummary>(() => {
    const usedRowsWithUsage = tokenStats.perRowTokens.length;
    const usedRowsWithDurations = tokenStats.perRowDurations?.length ?? 0;

    return {
      usedRowsWithUsage,
      avgTokensPerRow:
        usedRowsWithUsage > 0
          ? Math.round(tokenStats.totalTokens / usedRowsWithUsage)
          : 0,
      minTokensPerRow:
        usedRowsWithUsage > 0 ? Math.min(...tokenStats.perRowTokens) : 0,
      maxTokensPerRow:
        usedRowsWithUsage > 0 ? Math.max(...tokenStats.perRowTokens) : 0,
      usedRowsWithDurations,
      avgDurationMs:
        usedRowsWithDurations > 0
          ? Math.round((tokenStats.totalDurationMs ?? 0) / usedRowsWithDurations)
          : 0,
      minDurationMs:
        usedRowsWithDurations > 0
          ? Math.min(...(tokenStats.perRowDurations ?? []))
          : 0,
      maxDurationMs:
        usedRowsWithDurations > 0
          ? Math.max(...(tokenStats.perRowDurations ?? []))
          : 0,
    };
  }, [tokenStats]);

  return (
    <section className={styles.root}>
      <div className="panel-header">
        <h2>Stats</h2>
        <HelpDialog title="Stats labels" buttonLabel="Help for stats labels">
          {statsHelp}
        </HelpDialog>
      </div>

      {tokenStats.perRowTokens.length === 0 &&
      (tokenStats.perRowDurations ?? []).length === 0 ? (
        <div className={styles.muted}>No stats available.</div>
      ) : (
        <>
          {!tokenStats.tokensAvailable ? (
            <div className={styles.muted}>
              Token usage is not available for this run.
            </div>
          ) : (
            <StatPillRow title="Token usage summary">
              <StatPill label="total tokens" value={tokenStats.totalTokens} />
              <StatPill
                label="input tokens"
                value={tokenStats.totalPromptTokens}
              />
              <StatPill
                label="output tokens"
                value={tokenStats.totalCompletionTokens}
              />
              <StatPill
                label="cached tokens"
                value={tokenStats.totalCachedTokens}
              />
              <StatPill label="rows with usage" value={summary.usedRowsWithUsage} />
              <StatPill label="tokens/row" value={summary.avgTokensPerRow} />
              <StatPill
                label="token min/max"
                value={`${summary.minTokensPerRow}/${summary.maxTokensPerRow}`}
              />
              <StatPill label="input bytes" value={tokenStats.totalBytesIn} />
              <StatPill label="output bytes" value={tokenStats.totalBytesOut} />
              <StatPill label="total ms" value={tokenStats.totalDurationMs ?? 0} />
              <StatPill label="ms/row" value={summary.avgDurationMs} />
              <StatPill
                label="duration min/max"
                value={`${summary.minDurationMs}/${summary.maxDurationMs}`}
              />
            </StatPillRow>
          )}
        </>
      )}
    </section>
  );
}
