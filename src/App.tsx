import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import "./App.css";

type Tool = "text" | "pen" | "rect" | "line" | "eraser";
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

function makeEmptyDocument(): string[] {
  return [""];
}

/** 2点間のセルを並べる。線ツールと、ポインター移動間の隙間補完で使う。 */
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

/** 描画文字の優先度。交差判定は優先度より先に行う。 */
function getCharPriority(char: string): number {
  if (char === " ") return 0;

  if (char === "-" || char === "|" || char === "/" || char === "\\") {
    return 1;
  }

  if (char === "+") return 2;

  if (char === "*" || char === "#" || char === "@") {
    return 3;
  }

  if (char === "." || char === "," || char === ":") {
    return 1;
  }

  return 1;
}

function mergeDrawingChar(existingChar: string, newChar: string): string {
  if (existingChar === " ") return newChar;

  if (
    (existingChar === "-" && newChar === "|") ||
    (existingChar === "|" && newChar === "-")
  ) {
    return "+";
  }

  const existingPriority = getCharPriority(existingChar);
  const newPriority = getCharPriority(newChar);

  return newPriority < existingPriority ? existingChar : newChar;
}

/** 四角形同士の重なりを、標準枠の縦横方向に応じて処理する。 */
function mergeRectangleChar(
  existingChar: string,
  newChar: string,
  point: Point,
  start: Point,
  end: Point,
): string {
  const newEdge = getRectangleEdge(point, start, end);

  if (existingChar === "+") return "+";

  if (
    (newEdge === "horizontal" && existingChar === "|") ||
    (newEdge === "vertical" && existingChar === "-")
  ) {
    return "+";
  }

  if (
    (newEdge === "vertical" && existingChar === "|") ||
    (newEdge === "horizontal" && existingChar === "-")
  ) {
    return existingChar;
  }

  return mergeDrawingChar(existingChar, newChar);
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
  const penStrokeRef = useRef<Point[]>([]);

  const [documentText, setDocumentText] =
    useState<string[]>(makeEmptyDocument);
  const [tool, setTool] = useState<Tool>("text");
  const [color, setColor] = useState("#202124");
  const [penChar, setPenChar] = useState(".");
  const [rectStyle, setRectStyle] = useState<RectStyle>("plus");
  const [lineChar, setLineChar] = useState("auto");
  const [cursor, setCursor] = useState<Point | null>(null);
  const [textStartX, setTextStartX] = useState(0);
  const [dragStart, setDragStart] = useState<Point | null>(null);
  const [dragEnd, setDragEnd] = useState<Point | null>(null);
  const [penStroke, setPenStroke] = useState<Point[]>([]);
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
    const radius = Math.floor(eraserSize / 2);

    setDocumentText((current) => {
      let next = [...current];

      for (const point of points) {
        for (let y = point.y - radius; y <= point.y + radius; y++) {
          for (let x = point.x - radius; x <= point.x + radius; x++) {
            if (x >= 0 && y >= 0) {
              next = setTextAt(next, x, y, " ");
            }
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

    // 作品データのテキストを描画する。
    context.font = `${CELL_HEIGHT - 4}px monospace`;
    context.textBaseline = "top";

    documentText.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        context.fillStyle = color;
        context.fillText(row[x], x * CELL_WIDTH, y * CELL_HEIGHT + 2);
      }
    });

    // 文字カーソルをセル左端の縦線として表示する。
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
        const existingChar = getTextAt(documentText, point.x, point.y);
        const newChar = getRectangleChar(
          point,
          dragStart,
          dragEnd,
          rectStyle,
        );

        context.fillText(
          mergeRectangleChar(
            existingChar,
            newChar,
            point,
            dragStart,
            dragEnd,
          ),
          point.x * CELL_WIDTH,
          point.y * CELL_HEIGHT + 2,
        );
      }
    }

    // 線ツールのプレビュー。始点と終点を結ぶ直線を表示する。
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

    // ペンのプレビュー。ポインター移動に沿った点列を表示する。
    if (isDragging && tool === "pen") {
      context.fillStyle = color;

      for (const point of penStroke) {
        const existingChar = getTextAt(documentText, point.x, point.y);

        context.fillText(
          mergeDrawingChar(existingChar, penChar),
          point.x * CELL_WIDTH,
          point.y * CELL_HEIGHT + 2,
        );
      }
    }
  }, [
    color,
    cursor,
    documentText,
    dragEnd,
    dragStart,
    isDragging,
    lineChar,
    penChar,
    penStroke,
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

    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDragging(true);
    setDragStart(point);
    setDragEnd(point);

    if (tool === "eraser") {
      lastEraserPointRef.current = point;
      erasePoints([point]);
    }

    if (tool === "pen") {
      // ペンは始点・終点を結ぶのではなく、実際の移動経路を記録する。
      penStrokeRef.current = [point];
      setPenStroke([point]);
    }
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!isDragging) return;

    const point = getPointFromPointer(event);

    if (tool === "pen") {
      const previous = penStrokeRef.current.at(-1);

      if (!previous) {
        penStrokeRef.current = [point];
        setPenStroke([point]);
        return;
      }

      if (previous.x === point.x && previous.y === point.y) return;

      // ポインターイベント間で飛ばしたセルだけ補完する。
      // 描画全体を始点から終点への直線にはしない。
      const connectingPoints = drawLine(previous, point).slice(1);
      const nextStroke = [...penStrokeRef.current, ...connectingPoints];

      penStrokeRef.current = nextStroke;
      setPenStroke(nextStroke);
      return;
    }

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
          const newChar = getRectangleChar(
            point,
            dragStart,
            end,
            rectStyle,
          );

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
          const newChar = getLineChar(points, index, lineChar);
          const existingChar = getTextAt(next, point.x, point.y);

          next = setTextAt(
            next,
            point.x,
            point.y,
            mergeDrawingChar(existingChar, newChar),
          );
        });

        return next;
      });
    }

    if (tool === "pen") {
      const finalPenStroke = [...penStrokeRef.current];
      const lastPoint = finalPenStroke.at(-1);

      // pointerup位置が最後のpointermove位置と異なる場合も描画に含める。
      if (!lastPoint || lastPoint.x !== end.x || lastPoint.y !== end.y) {
        const connectingPoints = lastPoint
          ? drawLine(lastPoint, end).slice(1)
          : [end];

        finalPenStroke.push(...connectingPoints);
      }

      setDocumentText((current) => {
        let next = [...current];

        for (const point of finalPenStroke) {
          const existingChar = getTextAt(next, point.x, point.y);
          next = setTextAt(
            next,
            point.x,
            point.y,
            mergeDrawingChar(existingChar, penChar),
          );
        }

        return next;
      });

      penStrokeRef.current = [];
      setPenStroke([]);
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
      if (
        event.key === "ArrowLeft" ||
        event.key === "ArrowRight" ||
        event.key === "ArrowUp" ||
        event.key === "ArrowDown"
      ) {
        event.preventDefault();

        setCursor((current) => {
          if (!current) return current;

          switch (event.key) {
            case "ArrowLeft":
              return { ...current, x: Math.max(0, current.x - 1) };
            case "ArrowRight":
              return { ...current, x: current.x + 1 };
            case "ArrowUp":
              return { ...current, y: Math.max(0, current.y - 1) };
            case "ArrowDown":
              return { ...current, y: current.y + 1 };
            default:
              return current;
          }
        });

        return;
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
            className={tool === "pen" ? "active" : ""}
            onClick={() => setTool("pen")}
          >
            ペン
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

        {tool === "pen" && (
          <DrawingMenu
            title="ペン文字"
            value={penChar}
            onChange={setPenChar}
            options={[
              { value: ".", label: "点", preview: ". . . ." },
              { value: ",", label: "カンマ", preview: ", , , ," },
              { value: ":", label: "コロン", preview: ": : : :" },
              { value: "-", label: "横線", preview: "--------" },
              { value: "|", label: "縦線", preview: "|\n|\n|" },
              { value: "/", label: "右上がり", preview: "  /\n /\n/" },
              { value: "\\", label: "右下がり", preview: "\\\n \\\n  \\" },
              { value: "+", label: "交点", preview: "+" },
              { value: "*", label: "アスタリスク", preview: "* * * *" },
              { value: "#", label: "シャープ", preview: "# # # #" },
              { value: "@", label: "アットマーク", preview: "@ @ @ @" },
            ]}
          />
        )}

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
              <option value={1}>小（1×1）</option>
              <option value={3}>中（3×3）</option>
              <option value={5}>大（5×5）</option>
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
          onPointerCancel={handlePointerUp}
          aria-label="テキストを編集するキャンバス"
        />
      </section>

      <footer className="status">
        {tool === "text"
          ? "文字ツール：クリックして入力。Enterで次の行、Backspaceで戻る"
          : tool === "eraser"
            ? "消しゴム：クリックまたはドラッグして文字を消す"
            : tool === "pen"
              ? `ペン：${penChar} を使って自由に描画`
              : "ドラッグして描画"}
      </footer>
    </main>
  );
}

export default App;
