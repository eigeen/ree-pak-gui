// A texture on its stage: zoomed with the wheel around the pointer and dragged to pan, a larger mip decoded as it zooms in.
import { cleanup, effect, keymap, reduceMotion, resource, signal, Text, untracked, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { windowState } from "nsh/desktop";
import { t } from "nsh/i18n";
import { TextureImage, type Archive, type Channels } from "ree-native";

import { Segmented } from "../ui/segmented";
import { focusViewer, viewerHasKeys } from "./viewerParts";

/** The channels a texture shows as, as `Texture.channels` names them. */
type Shown = Exclude<Channels, "auto">;

/** Zoom limits, as points per texture pixel. */
const MIN_ZOOM = 1 / 64;
const MAX_ZOOM = 64;
/** The most pixels a side the viewer decodes. */
const MAX_PIXELS = 8192;
/** The stage's width from which its bar also names the format and the zooms a double press switches between. */
const NAMED = 640;
/** How much one wheel notch or key press zooms. */
const ZOOM_STEP = 1.2;
/** How quickly a zoom eases to its target: the time constant of its approach. */
const GLIDE_MS = 60;

/** Notches from a wheel event: Windows reports a notch as several lines (the system's lines per notch), a touchpad
 * in points. Each event of a mouse wheel is at least one notch, whatever the lines setting. */
function wheelNotches(mode: "points" | "lines", dy: number): number {
  if (mode === "points") return dy / 100;
  return Math.sign(dy) * Math.max(1, Math.abs(dy) / 3);
}

export function TextureStage(props: { archive: Archive; node: number }) {
  const scaleFactor = windowState()?.scaleFactor ?? 1;

  // The stage's size, and the texture on it: `zoom` points per texture pixel, its top left corner at `x`, `y`.
  const stage = signal({ width: 0, height: 0 });
  const view = signal({ zoom: 1, x: 0, y: 0 });
  /** Fitted to the stage until the user zooms or drags; it stays fitted as the stage resizes. */
  const fitted = signal(true);
  /** The most pixels a side asked of the texture shown; it grows with the zoom and never shrinks for that texture. */
  const wanted = signal<{ node: number; pixels: number } | null>(null);
  /** The channels the user chose, kept while stepping through textures; `null` lets each texture show what suits it. */
  const channels = signal<Shown | null>(null);

  const node = () => props.node;
  const decoded = resource(
    () => {
      const { archive } = props;
      const want = wanted();
      const n = node();
      return want?.node === n ? { archive, node: n, pixels: want.pixels, channels: (channels() ?? "auto") as Channels } : null;
    },
    async ({ archive, node, pixels, channels }) => ({ node, texture: await archive.texture(node, pixels, channels) }),
  );
  /** The texture of the node shown; a smaller mip of it stays on screen while a larger one decodes. */
  const texture = () => {
    const d = decoded();
    return d && d.node === node() ? d.texture : null;
  };
  const failed = () => decoded.error() !== undefined && !decoded.loading();

  const fitZoom = () => {
    const tex = texture();
    const { width, height } = stage();
    return tex && width > 0 ? Math.min(width / tex.width, height / tex.height) : 1;
  };
  const zoomAround = (zoom: number, px: number, py: number) => {
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
    const now = view();
    fitted.set(false);
    view.set({ zoom: next, x: px - ((px - now.x) * next) / now.zoom, y: py - ((py - now.y) * next) / now.zoom });
  };
  // Zooming eases to where the wheel or keys asked, around a point that stays put; a drag, a fit or a new zoom
  // takes over from it.
  let glide: { target: number; px: number; py: number; frame: number; last: number } | null = null;
  const stopGlide = () => {
    if (glide) cancelAnimationFrame(glide.frame);
    glide = null;
  };
  cleanup(stopGlide);
  const zoomBy = (notches: number, px: number, py: number) => {
    if (notches === 0) return;
    const from = glide ? glide.target : view().zoom;
    const target = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, from * Math.pow(ZOOM_STEP, -notches)));
    if (reduceMotion()) {
      stopGlide();
      zoomAround(target, px, py);
      return;
    }
    if (glide) {
      Object.assign(glide, { target, px, py });
      return;
    }
    const step = (time: number) => {
      const g = glide;
      if (!g) return;
      const k = 1 - Math.exp(-(g.last < 0 ? 16 : Math.max(0, time - g.last)) / GLIDE_MS);
      g.last = time;
      const now = view().zoom;
      // Eased in log space, so zooming in and out feel the same.
      const next = Math.abs(Math.log(g.target / now)) < 0.002 ? g.target : now * Math.pow(g.target / now, k);
      zoomAround(next, g.px, g.py);
      if (next === g.target) glide = null;
      else g.frame = requestAnimationFrame(step);
    };
    glide = { target, px, py, last: -1, frame: requestAnimationFrame(step) };
  };
  const fit = () => {
    stopGlide();
    const tex = texture();
    const { width, height } = stage();
    if (!tex) return;
    const zoom = fitZoom();
    fitted.set(true);
    view.set({ zoom, x: (width - tex.width * zoom) / 2, y: (height - tex.height * zoom) / 2 });
  };
  /** One texture pixel to one pixel of the screen, around the stage's middle or the point given. */
  const actualSize = (px = stage().width / 2, py = stage().height / 2) => {
    stopGlide();
    zoomAround(1 / scaleFactor, px, py);
  };

  // A new texture starts fitted, decoded for the stage; zooming in asks for more pixels.
  effect(() => {
    const n = node();
    const { width, height } = stage();
    if (width === 0) return;
    untracked(() => {
      fitted.set(true);
      if (wanted()?.node !== n) wanted.set({ node: n, pixels: decodeSize(Math.max(width, height) * scaleFactor) });
    });
  });
  effect(() => {
    if (fitted() && texture()) untracked(fit);
  });
  effect(() => {
    const tex = texture();
    const want = untracked(wanted);
    if (!tex || !want) return;
    const pixels = decodeSize(Math.max(tex.width, tex.height) * view().zoom * scaleFactor);
    if (pixels > want.pixels && want.pixels < Math.max(tex.width, tex.height)) untracked(() => wanted.set({ node: want.node, pixels }));
  });

  effect(() => {
    if (!viewerHasKeys()) return;
    return keymap.bind(
      {
        "0": fit,
        "1": () => actualSize(),
        "=": () => zoomBy(-1, stage().width / 2, stage().height / 2),
        "-": () => zoomBy(1, stage().width / 2, stage().height / 2),
      },
      { when: "notEditing" },
    );
  });

  // A drag pans; two presses in a row switch between fitting the stage and one pixel to one.
  let drag: { pageX: number; pageY: number; x: number; y: number } | null = null;
  let lastPress = { time: 0, x: 0, y: 0 };
  /** Where the pointer is on the stage: where a double press zooms to. */
  let pointer = { x: 0, y: 0 };

  const frame = () => {
    const tex = texture();
    const { zoom, x, y } = view();
    return tex ? { left: x, top: y, width: tex.width * zoom, height: tex.height * zoom } : null;
  };

  return (
    <>
      <View
        class="flex-1 overflow-hidden bg-field"
        onLayout={(event) => stage.set({ width: event.bounds.size.width, height: event.bounds.size.height })}
        onMouseMove={(event) => {
          pointer = event.position;
        }}
        onWheel={(event) => {
          zoomBy(wheelNotches(event.deltaMode, event.delta.y), event.position.x, event.position.y);
        }}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(event) => {
          focusViewer();
          const now = Date.now();
          const twice = now - lastPress.time < 350 && Math.hypot(event.pageX - lastPress.x, event.pageY - lastPress.y) < 6;
          lastPress = { time: twice ? 0 : now, x: event.pageX, y: event.pageY };
          if (twice) {
            if (fitted()) actualSize(pointer.x, pointer.y);
            else fit();
            drag = null;
            return true;
          }
          stopGlide();
          drag = { pageX: event.pageX, pageY: event.pageY, x: view().x, y: view().y };
          return true;
        }}
        onResponderMove={(event) => {
          if (!drag) return;
          fitted.set(false);
          view.set({ ...view(), x: drag.x + event.pageX - drag.pageX, y: drag.y + event.pageY - drag.pageY });
        }}
        onResponderRelease={() => {
          drag = null;
        }}
      >
        <If when={frame()}>
          {(box) => <TextureImage texture={texture()!.key} style={{ position: "absolute", ...box(), objectFit: "fill" }} />}
        </If>
        <If when={!texture()}>
          <View class="flex-1 items-center justify-center">
            <Text class="text-(length:--text-body) text-muted-foreground">{failed() ? t("preview.decodeFailed") : t("browser.loading")}</Text>
          </View>
        </If>
      </View>
      <View class="h-10 flex-row items-center gap-3 overflow-hidden px-4">
        <If when={texture()}>
          {(tex) => (
            <>
              <Text class="text-(length:--text-body) text-foreground">{`${tex().width} × ${tex().height}`}</Text>
              <If when={stage().width >= NAMED}><Text class="text-(length:--text-body) text-muted-foreground">{tex().format}</Text></If>
            </>
          )}
        </If>
        <View class="flex-1" />
        <Segmented<Shown>
          class={stage().width >= NAMED ? "h-6 w-72" : "h-6 w-56"}
          label={t("viewer.channels")}
          value={channels() ?? ((texture()?.channels as Shown | undefined) ?? "rgba")}
          options={[
            { value: "rgba", label: "RGBA" },
            { value: "rgb", label: "RGB" },
            { value: "red", label: "R" },
            { value: "green", label: "G" },
            { value: "blue", label: "B" },
            { value: "alpha", label: "A" },
          ]}
          onChange={(next) => channels.set(next)}
        />
        <If when={stage().width >= NAMED}>
          <BarButton label={t("viewer.fit")} onPress={fit} />
          <BarButton label={t("viewer.actual")} onPress={() => actualSize()} />
        </If>
        <Text class="w-11 text-end text-(length:--text-body) text-muted-foreground">{`${Math.round(view().zoom * scaleFactor * 100)}%`}</Text>
      </View>
    </>
  );
}

function BarButton(props: { label: string; onPress: () => void }) {
  return (
    <BaseButton accessibilityLabel={props.label} onPress={props.onPress} class={`h-6 justify-center rounded px-2 hover:bg-hover active:bg-pressed`}>
      <Text class="text-(length:--text-body) text-foreground">{props.label}</Text>
    </BaseButton>
  );
}

/** A power of two from 256 to the viewer's most, at or above `pixels`, so zooming decodes again only past a step. */
function decodeSize(pixels: number): number {
  return Math.min(MAX_PIXELS, Math.max(256, 2 ** Math.ceil(Math.log2(Math.max(1, pixels)))));
}
