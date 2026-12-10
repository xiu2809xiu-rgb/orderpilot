import { vi } from "vitest";

/**
 * Stands in for pdfjs-dist in every test (setup.ts registers it): jsdom cannot
 * run pdf.js, and a test of the page view is about what our code asks of
 * pdf.js, not about pdf.js. A test steers it through `fakePdf` and reads what
 * was asked of it from the same object.
 */

export interface FakeRender {
  readonly canvas: HTMLCanvasElement | null;
  readonly annotationMode: number | undefined;
  readonly width: number;
  readonly height: number;
  readonly pageNo: number;
  /** True when the document it was drawn from had been destroyed: a bug in the caller. */
  readonly onDestroyedDocument: boolean;
  readonly cancel: ReturnType<typeof vi.fn>;
  /** Ends a held render the way pdf.js does when the page is drawn. */
  readonly finish: () => void;
  /** Ends a held render with an error. */
  readonly fail: (error: unknown) => void;
}

export interface FakeTask {
  readonly options: Record<string, unknown>;
  readonly destroy: ReturnType<typeof vi.fn>;
  destroyed: boolean;
}

class FakePdf {
  /** The pages of the document, in points, as pdf.js would give them at scale 1. */
  pages = [{ width: 595.28, height: 841.89 }];
  /** When true a render stays open until the test finishes or fails it. */
  holdRenders = false;
  /** When false, cancel() leaves the render open, so a test can end a cancelled render itself. */
  cancelRejects = true;
  /** An error the next getDocument rejects with. */
  openError: unknown = undefined;
  /** An error every render rejects with. */
  renderError: unknown = undefined;
  tasks: FakeTask[] = [];
  renders: FakeRender[] = [];
  /** How many times each page was cleaned up after being drawn. */
  cleanups = 0;
  getDocument = vi.fn((options: Record<string, unknown>) =>
    this.#open(options),
  );

  reset(): void {
    this.pages = [{ width: 595.28, height: 841.89 }];
    this.holdRenders = false;
    this.cancelRejects = true;
    this.openError = undefined;
    this.renderError = undefined;
    this.tasks = [];
    this.renders = [];
    this.cleanups = 0;
    this.getDocument.mockClear();
  }

  #open(options: Record<string, unknown>) {
    const task: FakeTask = {
      options,
      destroyed: false,
      destroy: vi.fn(() => {
        task.destroyed = true;
        return Promise.resolve();
      }),
    };
    this.tasks.push(task);
    const failure = this.openError;
    const promise =
      failure === undefined
        ? Promise.resolve({
            numPages: this.pages.length,
            getPage: (pageNo: number) =>
              Promise.resolve(this.#page(pageNo, task)),
          })
        : Promise.reject(
            failure instanceof Error ? failure : new Error("open failed"),
          );
    // The caller handles the rejection; this keeps an unobserved one quiet.
    promise.catch(() => undefined);
    return { promise, destroy: task.destroy };
  }

  #page(pageNo: number, task: FakeTask) {
    const size = this.pages[pageNo - 1] ?? { width: 612, height: 792 };
    return {
      getViewport: ({ scale }: { scale: number }) => ({
        width: size.width * scale,
        height: size.height * scale,
      }),
      cleanup: () => {
        this.cleanups += 1;
        return true;
      },
      render: (params: {
        canvas: HTMLCanvasElement | null;
        viewport: { width: number; height: number };
        annotationMode?: number;
      }) => this.#render(pageNo, task, params),
    };
  }

  #render(
    pageNo: number,
    task: FakeTask,
    params: {
      canvas: HTMLCanvasElement | null;
      viewport: { width: number; height: number };
      annotationMode?: number;
    },
  ) {
    const settle: {
      resolve: () => void;
      reject: (error: unknown) => void;
    } = { resolve: () => undefined, reject: () => undefined };
    const promise = new Promise<void>((resolve, reject) => {
      settle.resolve = resolve;
      settle.reject = reject;
    });
    promise.catch(() => undefined);
    const cancel = vi.fn(() => {
      if (!this.cancelRejects) return;
      settle.reject(
        Object.assign(new Error("Rendering cancelled"), {
          name: "RenderingCancelledException",
        }),
      );
    });
    this.renders.push({
      canvas: params.canvas,
      annotationMode: params.annotationMode,
      width: params.viewport.width,
      height: params.viewport.height,
      pageNo,
      onDestroyedDocument: task.destroyed,
      cancel,
      finish: () => {
        settle.resolve();
      },
      fail: (error) => {
        settle.reject(error);
      },
    });
    if (this.renderError !== undefined) settle.reject(this.renderError);
    else if (!this.holdRenders) settle.resolve();
    return { promise, cancel };
  }
}

export const fakePdf = new FakePdf();

/** The module's shape: only what our wrapper imports. */
export const fakePdfjsModule = {
  AnnotationMode: { DISABLE: 0, ENABLE: 1, ENABLE_FORMS: 2, ENABLE_STORAGE: 3 },
  GlobalWorkerOptions: { workerSrc: "", rendererSrc: "" },
  getDocument: (options: Record<string, unknown>) =>
    fakePdf.getDocument(options),
};
