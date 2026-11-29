import { Fragment } from "react";
import type { MyStats } from "../../shared/types";
import { OUT_PEEK_HREF } from "../wall/memory";
import { BookCount, Cover, holderLabel, Name, personLabel } from "./BookCard";

// "1 friend", "2 friends": every counted noun here takes a plain "s".
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

// A member's numbers, as the ledger: the total and its split, the tiles, then a section per list with something to say.
export function MeStats({ stats }: { stats: MyStats }) {
  const { owned, collections } = stats;
  const history = stats.outNow + stats.holdingNow + stats.lentAllTime + stats.borrowedAllTime > 0 || stats.topLender !== null;
  if (owned === 0 && !history) {
    return <p className="me-lead">Your shelves are empty so far. <a href="/pair">Pair your first book</a></p>;
  }
  return (
    <div className="me-stats">
      {owned > 0 ? (
        <>
          <p className="me-total">
            <span className="me-total-n">{owned}</span> {owned === 1 ? "book" : "books"} across {count(collections.length, "collection")}
          </p>
          {collections.length > 1 && (
            <p className="me-split">
              {collections.map((c, i) => (
                <Fragment key={c.id}>
                  {i > 0 && " "}
                  <span className="me-split-item">{i > 0 && "· "}<a href={`/collections/${encodeURIComponent(c.id)}`}><Name>{c.name}</Name></a>{"\u00a0"}{c.count}</span>
                </Fragment>
              ))}
            </p>
          )}
        </>
      ) : (
        <p className="me-lead">You don't own any books here yet. <a href="/pair">Pair a book</a></p>
      )}
      <Tiles stats={stats} />
      {owned > 0 && <Years years={stats.addedByYear} />}
      {owned > 0 && stats.topAuthors.length > 0 && (
        <section className="me-section">
          <h2>Top authors</h2>
          <ul className="me-list me-authors">
            {stats.topAuthors.map((a) => <li key={a.name}><Name>{a.name}</Name> <BookCount n={a.books} /></li>)}
          </ul>
        </section>
      )}
      <Friends stats={stats} />
      {owned > 0 && stats.mostTravelled && (
        <section className="me-section">
          <h2>Most travelled</h2>
          <a className="me-travelled" href={`/copies/${encodeURIComponent(stats.mostTravelled.copyId)}`}>
            <Cover url={stats.mostTravelled.book.coverUrl} title={stats.mostTravelled.book.title} authors={stats.mostTravelled.book.authors} />
            <span className="me-travelled-text">
              <span className="me-travelled-title"><Name>{stats.mostTravelled.book.title}</Name></span>{" "}
              <span className="me-travelled-loans">lent {count(stats.mostTravelled.loans, "time")}</span>
            </span>
          </a>
        </section>
      )}
      {owned > 0 && (
        <section className="me-section">
          <h2>Labels</h2>
          <p>{stats.labelled} of {owned} labelled</p>
        </section>
      )}
    </div>
  );
}

// A tile at 0 is left out, and with all four at 0 there is no grid. The two "now" tiles open the list they count.
function Tiles({ stats }: { stats: MyStats }) {
  const tiles = [
    { n: stats.outNow, label: "lent out now", href: OUT_PEEK_HREF },
    { n: stats.holdingNow, label: "you're holding", href: "/holding" },
    { n: stats.lentAllTime, label: "lent, all time" },
    { n: stats.borrowedAllTime, label: "borrowed, all time" },
  ].filter((t) => t.n > 0);
  if (tiles.length === 0) return null;
  return (
    <ul className="me-tiles">
      {tiles.map((t) => {
        const body = <><span className="me-tile-n">{t.n}</span> <span className="me-tile-label">{t.label}</span></>;
        return <li key={t.label}>{t.href ? <a className="me-tile" href={t.href}>{body}</a> : <p className="me-tile">{body}</p>}</li>;
      })}
    </ul>
  );
}

// The bars are drawn for the eye only; the table beside them is what a screen reader reads.
function Years({ years }: { years: MyStats["addedByYear"] }) {
  if (years.length === 0) return null;
  const max = Math.max(1, ...years.map((y) => y.count));
  return (
    <section className="me-section">
      <h2>Added each year</h2>
      <div className="me-chart">
        <div className="me-bars" aria-hidden="true">
          {years.map((y) => (
            // A year with a book or two still shows above the baseline; a year with none is the baseline alone.
            <span key={y.year} className="me-bar" style={{ height: `${(y.count / max) * 100}%`, minHeight: y.count > 0 ? 2 : undefined }} />
          ))}
        </div>
        <div className="me-years" aria-hidden="true">
          <span>{years[0].year}</span>
          {years.length > 1 && <span>{years[years.length - 1].year}</span>}
        </div>
      </div>
      <table className="visually-hidden">
        <caption>Books added each year</caption>
        <thead><tr><th scope="col">Year</th><th scope="col">Books</th></tr></thead>
        <tbody>
          {years.map((y) => <tr key={y.year}><td>{y.year}</td><td>{y.count}</td></tr>)}
        </tbody>
      </table>
    </section>
  );
}

function Friends({ stats }: { stats: MyStats }) {
  const { lentTo, topBorrower, topLender } = stats;
  const lines = [
    lentTo > 0 && <li key="to">Lent to {count(lentTo, "friend")}</li>,
    lentTo > 0 && topBorrower && <li key="borrower"><Name>{holderLabel(topBorrower.who)}</Name> borrows most ({topBorrower.loans})</li>,
    topLender && <li key="lender">You borrow most from <Name>{personLabel(topLender.who)}</Name> ({topLender.loans})</li>,
  ].filter(Boolean);
  if (lines.length === 0) return null;
  return (
    <section className="me-section">
      <h2>Friends</h2>
      <ul className="me-list">{lines}</ul>
    </section>
  );
}
