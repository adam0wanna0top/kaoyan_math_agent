import { useEffect, useMemo, useState } from "react";
import { studyApi } from "../study-api";
import { FigureStore } from "./figure-store";

/** 一份讲义的图：打开时读回上次停的位置，退出或切到后台时把没存的存掉。 */
export function useFigureStore(documentId: string): { store: FigureStore; ready: boolean } {
  const [readyId, setReadyId] = useState<string | null>(null);
  const store = useMemo(
    () =>
      new FigureStore((key, state) => {
        void studyApi.saveFigure({ id: documentId, key, state }).catch((error: unknown) => console.warn("[study] 图的位置没存上", error));
      }),
    [documentId],
  );
  useEffect(() => {
    let live = true;
    void studyApi
      .figures(documentId)
      .then((saved) => live && store.load(saved ?? {}))
      .catch((error: unknown) => console.warn("[study] 读图的位置失败，从老师画的样子开始", error))
      .finally(() => live && setReadyId(documentId));
    const onHide = () => {
      if (document.visibilityState === "hidden") store.flush();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onHide);
      store.flush();
    };
  }, [documentId, store]);
  return { store, ready: readyId === documentId };
}
