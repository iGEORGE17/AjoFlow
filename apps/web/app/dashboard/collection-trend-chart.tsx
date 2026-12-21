"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./dashboard.module.css";

export type TrendMonth = {
  /** Short month name for the axis, such as "Dec". */
  label: string;
  /** Month and year for the tooltip and table, such as "December 2026". */
  fullLabel: string;
  year: number;
  expected: number;
  collected: number;
};

const money = (amount: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
}).format(amount);

const compactMoney = (amount: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  notation: "compact",
  maximumFractionDigits: 1,
}).format(amount);

/** A round step (1, 2, 2.5 or 5 × 10^n) at least as large as `value`. */
function niceStep(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const fraction = value / power;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * power;
}

/** A column with 4px rounded corners at its top, anchored to the baseline. */
function columnPath(x: number, baseline: number, width: number, height: number): string {
  const radius = Math.min(4, height, width / 2);
  const top = baseline - height;
  return [
    `M${x},${baseline}`,
    `V${top + radius}`,
    `Q${x},${top} ${x + radius},${top}`,
    `H${x + width - radius}`,
    `Q${x + width},${top} ${x + width},${top + radius}`,
    `V${baseline}`,
    "Z",
  ].join(" ");
}

const HEIGHT = 220;
const PAD = { top: 22, right: 8, bottom: 28, left: 52 };

/**
 * Expected dues against confirmed collections per month. Collected is the
 * series; expected is a neutral context bar beside it. Every value is also in
 * the table view, which the header button switches to.
 */
export default function CollectionTrendChart({ months }: { months: TrendMonth[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  const [active, setActive] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const hasData = months.some((month) => month.expected > 0 || month.collected > 0);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(280, Math.round(entry.contentRect.width)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [showTable, hasData]);

  const step = niceStep(Math.max(...months.map((month) => Math.max(month.expected, month.collected)), 1) / 3);
  const yMax = step * 3;
  const plotWidth = width - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const baseline = PAD.top + plotHeight;
  const slot = plotWidth / months.length;
  const barWidth = Math.min(22, Math.max(8, slot * 0.28));
  const gap = 2;
  const y = (value: number) => (value / yMax) * plotHeight;
  const latest = months.length - 1;
  const activeMonth = active === null ? null : months[active];
  const first = months[0];
  const last = months[latest];
  const periodLabel = first && last
    ? first.year === last.year ? `${first.label} – ${last.label} ${last.year}` : `${first.label} ${first.year} – ${last.label} ${last.year}`
    : "";

  return (
    <article className={`${styles.panel} ${styles.trendPanel}`} aria-labelledby="trend-title">
      <header className={styles.panelHeader}>
        <div>
          <h2 id="trend-title">Monthly collection trend</h2>
          <p>Expected vs. confirmed collections, {periodLabel}</p>
        </div>
        <div className={styles.trendTools}>
          {!showTable && hasData && (
            <span className={styles.legend}>
              <span><i className={styles.legendCollected} />Collected</span>
              <span><i className={styles.legendExpected} />Expected</span>
            </span>
          )}
          {hasData && (
            <button className={styles.textButton} onClick={() => setShowTable((current) => !current)} type="button">
              {showTable ? "View as chart" : "View as table"}
            </button>
          )}
        </div>
      </header>

      {!hasData ? (
        <p className={styles.panelEmpty}>No dues or payments in your circles over the last six months.</p>
      ) : showTable ? (
        <div className={styles.tableScroll}>
          <table className={styles.dataTable}>
            <thead>
              <tr><th scope="col">Month</th><th className={styles.numeric} scope="col">Expected</th><th className={styles.numeric} scope="col">Collected</th><th className={styles.numeric} scope="col">Rate</th></tr>
            </thead>
            <tbody>
              {months.map((month) => (
                <tr key={month.fullLabel}>
                  <th scope="row">{month.fullLabel}</th>
                  <td className={styles.numeric}>{money(month.expected)}</td>
                  <td className={styles.numeric}>{money(month.collected)}</td>
                  <td className={styles.numeric}>{month.expected > 0 ? `${Math.round((month.collected / month.expected) * 100)}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={styles.chartArea} ref={containerRef} onPointerLeave={() => setActive(null)}>
          <svg aria-hidden="true" className={styles.chartSvg} height={HEIGHT} width={width}>
            {[0, 1, 2, 3].map((tick) => {
              const tickY = baseline - y(step * tick);
              return (
                <g key={tick}>
                  <line className={tick === 0 ? styles.chartBaseline : styles.chartGrid} x1={PAD.left} x2={width - PAD.right} y1={tickY} y2={tickY} />
                  <text className={styles.chartAxisText} dominantBaseline="middle" textAnchor="end" x={PAD.left - 8} y={tickY}>{compactMoney(step * tick)}</text>
                </g>
              );
            })}
            {months.map((month, index) => {
              const center = PAD.left + slot * index + slot / 2;
              const expectedX = center - barWidth - gap / 2;
              const collectedX = center + gap / 2;
              const expectedHeight = y(month.expected);
              const collectedHeight = y(month.collected);
              return (
                <g key={month.fullLabel}>
                  {active === index && <rect className={styles.chartHover} height={plotHeight + 8} rx={6} width={slot - 6} x={center - (slot - 6) / 2} y={PAD.top - 8} />}
                  {expectedHeight > 0 && <path className={styles.barExpected} d={columnPath(expectedX, baseline, barWidth, expectedHeight)} />}
                  {collectedHeight > 0 && <path className={styles.barCollected} d={columnPath(collectedX, baseline, barWidth, collectedHeight)} />}
                  {index === latest && month.collected > 0 && (
                    <text className={styles.chartValueText} textAnchor="middle" x={collectedX + barWidth / 2} y={baseline - collectedHeight - 6}>{compactMoney(month.collected)}</text>
                  )}
                  <text className={index === latest ? styles.chartAxisTextStrong : styles.chartAxisText} textAnchor="middle" x={center} y={HEIGHT - 8}>{month.label}</text>
                </g>
              );
            })}
          </svg>
          {/* One focusable hit target per month, the full column wide. */}
          <div className={styles.chartHitLayer} style={{ left: PAD.left, width: plotWidth, top: PAD.top - 8, height: plotHeight + 8 }}>
            {months.map((month, index) => (
              <button
                aria-label={`${month.fullLabel}: ${money(month.collected)} collected of ${money(month.expected)} expected`}
                className={styles.chartHit}
                key={month.fullLabel}
                onBlur={() => setActive(null)}
                onFocus={() => setActive(index)}
                onPointerEnter={() => setActive(index)}
                type="button"
              />
            ))}
          </div>
          {activeMonth && active !== null && (
            <div
              aria-hidden="true"
              className={styles.chartTooltip}
              style={{
                left: Math.min(Math.max(PAD.left + slot * active + slot / 2, 90), width - 90),
                top: Math.max(baseline - y(Math.max(activeMonth.expected, activeMonth.collected)) - 12, 0),
              }}
            >
              <span className={styles.tooltipTitle}>{activeMonth.fullLabel}</span>
              <span className={styles.tooltipRow}><i className={styles.keyCollected} /><strong>{money(activeMonth.collected)}</strong> Collected</span>
              <span className={styles.tooltipRow}><i className={styles.keyExpected} /><strong>{money(activeMonth.expected)}</strong> Expected</span>
              {activeMonth.expected > 0 && <span className={styles.tooltipNote}>{Math.round((activeMonth.collected / activeMonth.expected) * 100)}% collected</span>}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
