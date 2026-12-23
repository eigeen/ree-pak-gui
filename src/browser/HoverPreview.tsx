// What a texture or a model in the list looks like, beside the pointer resting on its row.
import { effect, Overlay, signal, untracked, View } from "nsh";
import type { Archive, Row, Texture } from "ree-native";
import { TextureImage } from "ree-native";

import { surfaceShadow } from "@/lib/ui/theme";
import { hasThumbnail } from "../store";
import { cachedThumbnail, requestThumbnail } from "./thumbnails";

/** How long the pointer rests before the first preview; from one row on to the next it follows at once. */
const REST = 350;
const SIDE = 208;

type Point = { x: number; y: number };

export function createHoverPreview() {
  const shown = signal<{ node: number; at: Point } | null>(null);
  let over: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hide = () => {
    clearTimeout(timer);
    over = null;
    shown.set(null);
  };
  return {
    shown,
    hide,
    enter(row: Row, at: Point) {
      clearTimeout(timer);
      over = row.node;
      if (!hasThumbnail(row)) return shown.set(null);
      const show = () => shown.set({ node: row.node, at });
      if (untracked(shown)) show();
      else timer = setTimeout(show, REST);
    },
    /** The next row may have been entered already. */
    leave(row: Row) {
      if (over === row.node) hide();
    },
  };
}

export function HoverPreview(props: { archive: Archive; node: number; at: Point }) {
  const texture = signal<Texture | null | undefined>(undefined);
  effect(() => {
    const { archive, node } = props;
    texture.set(cachedThumbnail(archive, node));
    if (untracked(texture) !== undefined) return;
    return requestThumbnail(archive, node, (made) => {
      if (props.node === node) texture.set(made);
    });
  });
  return (
    <If when={texture()}>
      {(image) => (
        <Overlay anchor={props.at} placement="right" offset={12} margin={8} style={{ pointerEvents: "none" }}>
          <View class="rounded-xl bg-popover p-2" style={{ boxShadow: surfaceShadow("overlay") }}>
            <TextureImage texture={image().key} style={{ width: SIDE, height: SIDE, objectFit: "contain" }} />
          </View>
        </Overlay>
      )}
    </If>
  );
}
