// 비즈플레이 페이지 안에서 실행된다. 보이는 표의 글자만 읽고, 페이지를 바꾸거나 요청을 보내지 않는다.
// executeScript 로 넘겨지므로 바깥 변수를 쓸 수 없다.
export function collect() {
  const visible = (el) => el.getClientRects().length > 0;
  const read = (cell) => {
    const input = cell.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=password])');
    return (cell.innerText || input?.value || cell.title || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  };
  const tables = [...document.querySelectorAll('table')]
    .filter((t) => !t.querySelector('table') && visible(t))
    .map((t) => [...t.rows].filter(visible).slice(0, 1000).map((r) => [...r.cells].flatMap((c) => [read(c), ...Array(Math.min(Math.max(c.colSpan, 1), 50) - 1).fill('')])))
    .filter((rows) => rows.length);
  const count = (s) => document.querySelectorAll(s).length;
  return { path: location.host + location.pathname, tables, shape: { iframe: count('iframe'), canvas: count('canvas'), grid: count('[role=grid]'), row: count('[role=row]'), li: count('li') } };
}
