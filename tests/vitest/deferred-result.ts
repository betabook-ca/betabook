import type { ActionResult } from "@/lib/action-result";

export function deferredResult() {
  let finish!: (value: ActionResult<number>) => void;
  const promise = new Promise<ActionResult<number>>((resolve) => {
    finish = resolve;
  });
  return { promise, finish: (value: number) => finish({ ok: true, value }) };
}
