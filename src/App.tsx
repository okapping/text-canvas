import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import "./App.css";

type Tool = "text" | "rect" | "line" | "eraser";
type RectStyle = "plus" | "asterisk" | "hash" | "at";
type Point = { x: number; y: number };
type EraserSize = 1 | 3 | 5;

type MenuOption = {
  value: string;
  label: string;
  preview: string;
};

const CELL_WIDTH = 16;
const CELL_HEIGHT = 24;
const CANVAS_WIDTH = 1600;
const CANVAS_HEIGHT = 1000;

// ここが作品データ。セルオブジェクトではなく、行ごとのテキストとして保持する。
function makeEmptyDocument(): string[] {
  return [""];
}

function drawLine(start: Point, end: Point): Point[] {
  const points: Point[] = [];
  let x = start.x;
  let y = start.y;

  const dx = Math.abs(end.x - start.x);
  const dy = Math.abs(end.y - start.y);
  const sx = start.x < end.x ? 1 : -1;
  const sy = start.y < end.y ? 1 : -1;
  let error = dx - dy;

  while (true) {
    points.push({ x, y });

    if (x === end.x && y === end.y) break;

    const doubledError = 2 * error;

    if (doubledError > -dy) {
      error -= dy;
      x += sx;
    }

    if (doubledError < dx) {
      error += dx;
      y += sy;
    }
  }

  return points;
}

function getRectanglePoints(start: Point, end: Point): Point[] {
  const left = Math.min(start.x, end.x);
  const right = Math.max(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const bottom = Math.max(start.y, end.y);
  const points: Point[] = [];

  for (let x = left; x <= right; x++) {
    points.push({ x, y: top });

    if (bottom !== top) {
      points.push({ x, y: bottom });
    }
  }

  for (let y = top + 1; y < bottom; y++) {
    points.push({ x: left, y });

    if (right !== left) {
      points.push({ x: right, y });
    }
  }

  return points;
}

function getRectangleChar(
  point: Point,
  start: Point,
  end: Point,
  style: RectStyle,
): string {
  // 同じ枠スタイルの文字を使い、交差した時だけ + にする。
  if (style === "asterisk") return "*";
  if (style === "hash") return "#";
  if (style === "at") return "@";

  const left = Math.min(start.x, end.x);
  const right = Math.max(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const bottom = Math.max(start.y, end.y);

  const isHorizontalEdge = point.y === top || point.y === bottom;
  const isVerticalEdge = point.x === left || point.x === right;

  if (isHorizontalEdge && isVerticalEdge) return "+";
  if (isHorizontalEdge) return "-";
  return "|";
}
function getRectangleEdge(
  point: Point,
  start: Point,
  end: Point,
): "horizontal" | "vertical" | "corner" {
  const left = Math.min(start.x, end.x);
  const right = Math.max(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const bottom = Math.max(start.y, end.y);

  const isHorizontalEdge = point.y === top || point.y === bottom;
  const isVerticalEdge = point.x === left || point.x === right;

  if (isHorizontalEdge && isVerticalEdge) return "corner";
  if (isHorizontalEdge) return "horizontal";
  return "vertical";
}

function mergeRectangleChar(
  existingChar: string,
  newChar: string,
  point: Point,
  start: Point,
  end: Point,
): string {
  const newEdge = getRectangleEdge(point, start, end);

  // 既存の交点は交点のままにする。
  if (existingChar === "+") return "+";

  // 縦線と横線が交わる場合だけ「+」にする。
  if (
    (newEdge === "horizontal" && existingChar === "|") ||
    (newEdge === "vertical" && existingChar === "-")
  ) {
    return "+";
  }

  // 縦線どうし・横線どうしの重なりは、既存の線を維持する。
  if (
    (newEdge === "vertical" && existingChar === "|") ||
    (newEdge === "horizontal" && existingChar === "-")
  ) {
    return existingChar;
  }

  return newChar;
}

function getAutoLineChar(points: Point[], index: number): string {
  const previous = points[Math.max(0, index - 1)];
  const next = points[Math.min(points.length - 1, index + 1)];

  const dx = next.x - previous.x;
  const dy = next.y - previous.y;

  if (dx === 0 && dy === 0) return "*";

  const slope = Math.abs(dy / dx);

  if (slope < 0.3) return "-";
  if (slope > 3) return "|";

  return dx * dy < 0 ? "/" : "\\";
}

function getLineChar(points: Point[], index: number, style: string): string {
  if (style !== "auto") return style;
  return getAutoLineChar(points, index);
}

function getTextAt(documentText: string[], x: number, y: number): string {
  return documentText[y]?.[x] ?? " ";
}

function setTextAt(
  documentText: string[],
  x: number,
  y: number,
  char: string,
): string[] {
  if (x < 0 || y < 0) return documentText;

  const next = [...documentText];

  while (next.length <= y) {
    next.push("");
  }

  const row = next[y] ?? "";
  const paddedRow = row.padEnd(x, " ");
  next[y] = paddedRow.slice(0, x) + char + paddedRow.slice(x + 1);

  return next;
}

// function isAsciiFrameChar(char: string): boolean {
//   return char === "+" || char === "-" || char === "|" ||
//     char === "*" || char === "#" || char === "@";
// }

function DrawingMenu({
  title,
  value,
  options,
  onChange,
}: {
  title: string;
  value: string;
  options: MenuOption[];
  onChange: (value: string) => void;
}) {
  const selected = options.find((option) => option.value === value);

  return (
    <details className="drawing-menu">
      <summary>
        {title}: {selected?.label ?? value}
      </summary>

      <div className="drawing-menu-list">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={option.value === value ? "selected" : ""}
            onClick={(event) => {
              onChange(option.value);
              event.currentTarget.closest("details")?.removeAttribute("open");
            }}
          >
            <span className="drawing-menu-label">{option.label}</span>
            {/* <code className="drawing-menu-preview">{option.preview}</code> */}
            <pre className="drawing-menu-preview">{option.preview}</pre>
          </button>
        ))}
      </div>
    </details>
  );
}

function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastEraserPointRef = useRef<Point | null>(null);

  const [documentText, setDocumentText] =
    useState<string[]>(makeEmptyDocument);
  const [tool, setTool] = useState<Tool>("text");
  const [color, setColor] = useState("#202124");
  const [rectStyle, setRectStyle] = useState<RectStyle>("plus");
  const [lineChar, setLineChar] = useState("auto");
  const [cursor, setCursor] = useState<Point | null>(null);
  const [textStartX, setTextStartX] = useState(0);
  const [dragStart, setDragStart] = useState<Point | null>(null);
  const [dragEnd, setDragEnd] = useState<Point | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [eraserSize, setEraserSize] = useState<EraserSize>(1);

  const getPointFromPointer = (
    event: PointerEvent<HTMLCanvasElement>,
  ): Point => {
    const canvas = canvasRef.current!;
    const bounds = canvas.getBoundingClientRect();
    const canvasX = (event.clientX - bounds.left) * (canvas.width / bounds.width);
    const canvasY = (event.clientY - bounds.top) * (canvas.height / bounds.height);

    return {
      x: Math.max(0, Math.floor(canvasX / CELL_WIDTH)),
      y: Math.max(0, Math.floor(canvasY / CELL_HEIGHT)),
    };
  };

  const erasePoints = (points: Point[]) => {
    setDocumentText((current) => {
      let next = [...current];
      const radius = Math.floor(eraserSize / 2);

      for (const point of points) {
        for (let y = point.y - radius; y <= point.y + radius; y++) {
          for (let x = point.x - radius; x <= point.x + radius; x++) {
            next = setTextAt(next, x, y, " ");
          }
        }
      }

      return next;
    });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");

    if (!canvas || !context) return;

    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);

    // グリッドは配置補助用で、作品データには含まない。
    // context.strokeStyle = "#eeeeee";
    // context.lineWidth = 1;
    // context.beginPath();

    // for (let x = 0; x <= canvas.width; x += CELL_WIDTH) {
    //   context.moveTo(x, 0);
    //   context.lineTo(x, canvas.height);
    // }

    // for (let y = 0; y <= canvas.height; y += CELL_HEIGHT) {
    //   context.moveTo(0, y);
    //   context.lineTo(canvas.width, y);
    // }

    // context.stroke();

    // 作品データのテキストを描画する。
    context.font = `${CELL_HEIGHT - 4}px monospace`;
    context.textBaseline = "top";

    documentText.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        context.fillStyle = color;
        context.fillText(row[x], x * CELL_WIDTH, y * CELL_HEIGHT + 2);
      }
    });

    // 文字入力位置を表示する。
    if (tool === "text" && cursor) {
      const cursorX = cursor.x * CELL_WIDTH + 1;
      const top = cursor.y * CELL_HEIGHT + 2;
      const bottom = (cursor.y + 1) * CELL_HEIGHT - 2;

      context.beginPath();
      context.strokeStyle = "#4677e8";
      context.lineWidth = 2;
      context.moveTo(cursorX, top);
      context.lineTo(cursorX, bottom);
      context.stroke();
    }

    // 四角形プレビュー。
    if (isDragging && dragStart && dragEnd && tool === "rect") {
      const points = getRectanglePoints(dragStart, dragEnd);
      context.fillStyle = color;

      for (const point of points) {
        context.fillText(
          getRectangleChar(point, dragStart, dragEnd, rectStyle),
          point.x * CELL_WIDTH,
          point.y * CELL_HEIGHT + 2,
        );
      }
    }

    // 線プレビュー。
    if (isDragging && dragStart && dragEnd && tool === "line") {
      const points = drawLine(dragStart, dragEnd);
      context.fillStyle = color;

      points.forEach((point, index) => {
        context.fillText(
          getLineChar(points, index, lineChar),
          point.x * CELL_WIDTH,
          point.y * CELL_HEIGHT + 2,
        );
      });
    }
  }, [
    color,
    cursor,
    documentText,
    dragEnd,
    dragStart,
    isDragging,
    lineChar,
    rectStyle,
    tool,
  ]);

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    const point = getPointFromPointer(event);

    if (tool === "text") {
      setCursor(point);
      setTextStartX(point.x);
      return;
    }

    setIsDragging(true);
    setDragStart(point);
    setDragEnd(point);
    event.currentTarget.setPointerCapture(event.pointerId);

    if (tool === "eraser") {
      lastEraserPointRef.current = point;
      erasePoints([point]);
    }
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!isDragging) return;

    const point = getPointFromPointer(event);
    setDragEnd(point);

    if (tool === "eraser") {
      const previous = lastEraserPointRef.current ?? point;
      erasePoints(drawLine(previous, point));
      lastEraserPointRef.current = point;
    }
  };

  const handlePointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!isDragging || !dragStart) return;

    const end = getPointFromPointer(event);

    if (tool === "rect") {
      const points = getRectanglePoints(dragStart, end);

      setDocumentText((current) => {
        let next = [...current];

        for (const point of points) {
          const existingChar = getTextAt(next, point.x, point.y);
          const newChar = getRectangleChar(point, dragStart, end, rectStyle);

          // 既存のASCII枠文字との交点は + にする。
          // const finalChar = isAsciiFrameChar(existingChar) ? "+" : newChar;
          const finalChar = mergeRectangleChar(
            existingChar,
            newChar,
            point,
            dragStart,
            end,
          );

          next = setTextAt(next, point.x, point.y, finalChar);
        }

        return next;
      });
    }

    if (tool === "line") {
      const points = drawLine(dragStart, end);

      setDocumentText((current) => {
        let next = [...current];

        points.forEach((point, index) => {
          next = setTextAt(
            next,
            point.x,
            point.y,
            getLineChar(points, index, lineChar),
          );
        });

        return next;
      });
    }

    setIsDragging(false);
    setDragStart(null);
    setDragEnd(null);
    lastEraserPointRef.current = null;
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (tool !== "text" || !cursor) return;

      if (event.key === " ") {
        event.preventDefault();
      }

      if (event.key === "Enter") {
        event.preventDefault();

        setCursor({
          x: textStartX,
          y: cursor.y + 1,
        });
        return;
      }

      if (event.key === "Backspace") {
        event.preventDefault();

        const previous = {
          x: Math.max(textStartX, cursor.x - 1),
          y: cursor.y,
        };

        setDocumentText((current) =>
          setTextAt(current, previous.x, previous.y, " "),
        );
        setCursor(previous);
        return;
      }

      if (event.key.length !== 1) return;

      setDocumentText((current) =>
        setTextAt(current, cursor.x, cursor.y, event.key),
      );

      setCursor({
        x: cursor.x + 1,
        y: cursor.y,
      });
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [cursor, textStartX, tool]);

  const clearDocument = () => {
    setDocumentText(makeEmptyDocument());
    setCursor(null);
  };

  const exportText = () => {
    const text = documentText.map((row) => row.replace(/\s+$/, "")).join("\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "drawing.txt";
    link.click();

    URL.revokeObjectURL(url);
  };

  return (
    <main className="app">
      <header className="toolbar">
        <strong className="title">Text Canvas</strong>

        <div className="tools" aria-label="描画ツール">
          <button
            className={tool === "text" ? "active" : ""}
            onClick={() => setTool("text")}
          >
            文字
          </button>

          <button
            className={tool === "rect" ? "active" : ""}
            onClick={() => setTool("rect")}
          >
            四角形
          </button>

          <button
            className={tool === "line" ? "active" : ""}
            onClick={() => setTool("line")}
          >
            線
          </button>

          <button
            className={tool === "eraser" ? "active" : ""}
            onClick={() => setTool("eraser")}
          >
            消しゴム
          </button>
        </div>

        {tool === "rect" && (
          <DrawingMenu
            title="四角形"
            value={rectStyle}
            onChange={(value) => setRectStyle(value as RectStyle)}
            options={[
              {
                value: "plus",
                label: "標準枠",
                preview: "+----+\n|    |\n+----+",
              },
              {
                value: "asterisk",
                label: "アスタリスク枠",
                preview: "******\n*    *\n******",
              },
              {
                value: "hash",
                label: "シャープ枠",
                preview: "######\n#    #\n######",
              },
              {
                value: "at",
                label: "アットマーク枠",
                preview: "@@@@@@\n@    @\n@@@@@@",
              },
            ]}
          />
        )}

        {tool === "line" && (
          <DrawingMenu
            title="線"
            value={lineChar}
            onChange={setLineChar}
            options={[
              {
                value: "auto",
                label: "傾きに合わせる",
                preview: "--- \\ | /",
              },
              {
                value: "-",
                label: "横線",
                preview: "--------",
              },
              {
                value: "|",
                label: "縦線",
                preview: "|\n|\n|",
              },
              {
                value: "/",
                label: "右上がり",
                preview: "  /\n /\n/",
              },
              {
                value: "\\",
                label: "右下がり",
                preview: "\\\n \\\n  \\",
              },
              {
                value: ".",
                label: "点線",
                preview: ". . . . .",
              },
              {
                value: "*",
                label: "アスタリスク",
                preview: "* * * * *",
              },
            ]}
          />
        )}
        {tool === "eraser" && (
          <label className="toolbar-select">
            サイズ
            <select
              value={eraserSize}
              onChange={(event) =>
                setEraserSize(Number(event.target.value) as EraserSize)
              }
            >
              <option value={1}>小</option>
              <option value={3}>中</option>
              <option value={5}>大</option>
            </select>
          </label>
        )}

        <label className="color-picker">
          プレビュー色
          <input
            type="color"
            value={color}
            onChange={(event) => setColor(event.target.value)}
          />
        </label>

        <button onClick={clearDocument}>全消去</button>
        <button onClick={exportText}>TXT出力</button>
      </header>

      <section className="workspace">
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          aria-label="テキストを編集するキャンバス"
        />
      </section>

      <footer className="status">
        {tool === "text"
          ? "文字ツール：クリックして入力。Enterで次の行、Backspaceで戻る"
          : tool === "eraser"
            ? "消しゴム：クリックまたはドラッグして文字を消す"
            : "ドラッグして描画"}
      </footer>
    </main>
  );
}

export default App;
