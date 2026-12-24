import Link from "next/link";
import { inboxHref } from "@/domain/inbox";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { DemoState } from "@/demo/schema";
import {
  filterPipeline,
  formatMoney,
  pipelineRows,
  stages,
  sumNet,
  type PipelineRow,
} from "@/domain/dashboard";
import { beforeVat } from "@/domain/totals";
import { Card, Button } from "@/components/ui";
function PipelineItem({ row }: { row: PipelineRow }) {
  return (
    <Link className="pipeline-item" href={row.href}>
      <span className="meta">
        <span>{row.id}</span>
        <span>{row.meta}</span>
      </span>
      <strong>{row.customer}</strong>
      <p>{row.subject}</p>
      <span className="bottom">
        <span>{row.net === null ? "Bez ceny" : formatMoney(row.net)}</span>
        <span aria-hidden="true">↗</span>
      </span>
    </Link>
  );
}
export function Pipeline({
  state,
  stage,
  onStage,
}: {
  state: DemoState;
  stage: string;
  onStage: (stage: string) => void;
}) {
  const boardRef = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ previous: false, next: false });
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"board" | "list">("board");
  const all = pipelineRows(state),
    open = all.filter((row) => row.stage < 6),
    rows = filterPipeline(all, stage, query);
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const update = () =>
      setScroll({
        previous: board.scrollLeft > 1,
        next: board.scrollLeft + board.clientWidth < board.scrollWidth - 1,
      });
    const observer = new ResizeObserver(update);
    observer.observe(board);
    board.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      board.removeEventListener("scroll", update);
    };
  }, [mode, stage]);
  const moveBoard = (direction: number) => {
    const board = boardRef.current;
    board?.scrollBy({
      left: direction * Math.max(230, board.clientWidth * 0.75),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  };
  return (
    <>
      <div className="pipeline-stats">
        <Card>
          <small>Aktivní případy</small>
          <strong>{open.length}</strong>
        </Card>
        <Card>
          <small>Hodnota otevřených zakázek{beforeVat(state)}</small>
          <strong>{formatMoney(sumNet(open))}</strong>
        </Card>
        <Card>
          <small>Čeká na sklad</small>
          <strong>{all.filter((row) => row.stage === 3).length}</strong>
        </Card>
      </div>
      <div className="pipeline-toolbar">
        <input
          aria-label="Hledat případy"
          placeholder="Hledat zákazníka, zakázku…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          aria-label="Filtrovat fázi"
          value={stage}
          onChange={(event) => onStage(event.target.value)}
        >
          <option value="all">Všechny fáze</option>
          {stages.map(([label], i) => (
            <option key={label} value={i}>
              {label}
            </option>
          ))}
        </select>
        <span className="spacer" />
        <Button
          primary={mode === "board"}
          aria-pressed={mode === "board"}
          onClick={() => setMode("board")}
        >
          Kanban
        </Button>
        <Button
          primary={mode === "list"}
          aria-pressed={mode === "list"}
          onClick={() => setMode("list")}
        >
          Seznam
        </Button>
        <Link className="button primary" href={inboxHref()}>
          + Nová poptávka
        </Link>
      </div>
      <p className="pipeline-hint" role="status">
        {rows.length} z {all.length} případů · Hodnoty
        {beforeVat(state) && `${beforeVat(state)},`} jen u případů s cenou. Fáze
        se mění podle skutečných kroků v zakázce, nikoli přesunem karty.
      </p>
      {mode === "board" ? (
        <div className="board-scroll-shell">
          <div className="board-navigation">
            <span>
              {stage === "all" ? "7 fází zakázky" : "Vybraná fáze"}
              {(scroll.previous || scroll.next) && " · Posuňte pro další"}
            </span>
            <div>
              <Button
                aria-label="Předchozí fáze"
                disabled={!scroll.previous}
                onClick={() => moveBoard(-1)}
              >
                ←
              </Button>
              <Button
                aria-label="Další fáze"
                disabled={!scroll.next}
                onClick={() => moveBoard(1)}
              >
                →
              </Button>
            </div>
          </div>
          <div
            ref={boardRef}
            className="pipeline-board"
            tabIndex={0}
            role="region"
            aria-label="Průběh zakázek – vodorovně posuvná tabule"
          >
            {stages.map(([label, color], i) => {
              if (stage !== "all" && Number(stage) !== i) return null;
              const group = rows.filter((row) => row.stage === i);
              return (
                <section
                  className="pipeline-col"
                  key={label}
                  style={{ "--stage": color } as CSSProperties}
                >
                  <h2 className="pipeline-colhead">
                    <span className="pipeline-dot" />
                    {label}
                    <span className="pipeline-count">{group.length}</span>
                  </h2>
                  <div className="pipeline-value">
                    {group.some((row) => row.net !== null)
                      ? formatMoney(sumNet(group))
                      : "Bez ocenění"}
                  </div>
                  {group.map((row) => (
                    <PipelineItem key={row.id} row={row} />
                  ))}
                  {!group.length && (
                    <div className="pipeline-empty">Žádné případy</div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <Card>
          <div className="pipeline-table">
            <table className="table">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Zákazník / předmět</th>
                  <th>Fáze</th>
                  <th>{beforeVat(state).trim() ? "Bez DPH" : "Cena"}</th>
                  <th>
                    <span className="sr-only">Akce</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.id}</td>
                    <td>
                      <b>{row.customer}</b>
                      <br />
                      <small>{row.subject}</small>
                    </td>
                    <td>{stages[row.stage][0]}</td>
                    <td>{row.net === null ? "—" : formatMoney(row.net)}</td>
                    <td>
                      <Link
                        className="button"
                        href={row.href}
                        aria-label={`Otevřít ${row.id}`}
                      >
                        Otevřít
                      </Link>
                    </td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={5}>Žádné odpovídající případy.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <p className="pipeline-hint">
        Samostatné zakázky a nové e-mailové poptávky jsou vedeny odděleně;
        párování probíhá pouze podle existující vazby na kalkulaci.
      </p>
    </>
  );
}
