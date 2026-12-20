import { count } from "./format";

/** "before → after", read aloud as "before to after". */
export function Change({ before, after }: { before: number; after: number }) {
  return (
    <span className="change">
      {count(before)}
      <svg className="arrow" aria-hidden="true"><use href="#arrow" /></svg>
      <span className="sr"> to </span>
      {count(after)}
    </span>
  );
}
