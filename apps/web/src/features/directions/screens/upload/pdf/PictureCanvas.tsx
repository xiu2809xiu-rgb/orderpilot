import { useMemo } from "react";
import { useTranslation } from "react-i18next";

// Chunks keep the argument list of fromCharCode short for a large picture.
export function dataUrlOf(bytes: ArrayBuffer, mediaType: string): string {
  const view = new Uint8Array(bytes);
  let binary = "";
  for (let at = 0; at < view.length; at += 0x8000) {
    binary += String.fromCharCode(...view.subarray(at, at + 0x8000));
  }
  return `data:${mediaType};base64,${btoa(binary)}`;
}

/**
 * A stored photo or scan, over the whole sheet. It has a text alternative that
 * says where the words are: the list "Text the AI read" is the way to them for
 * anyone who cannot see it. It is drawn from a data: URL, because the page policy
 * allows data: images and refuses blob: ones (ADR 0085).
 */
export function PictureCanvas({
  name,
  pageNo,
  bytes,
  mediaType,
}: {
  name: string;
  pageNo: number;
  bytes: ArrayBuffer;
  mediaType: string;
}) {
  const { t } = useTranslation("directions-intake");
  const url = useMemo(() => dataUrlOf(bytes, mediaType), [bytes, mediaType]);
  return (
    <img
      src={url}
      alt={t("picture.alt", { page: pageNo, name })}
      draggable={false}
      className="absolute inset-0 size-full object-fill"
    />
  );
}
