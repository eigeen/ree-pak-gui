// A mesh drawn by the renderer `ree/model`: dragged to turn it, the wheel to come closer, a double press to see it whole
// again. Its meshes and materials are counted beneath.
import { effect, gpuView, resource, signal, Text, token, View } from "nsh";
import { t } from "nsh/i18n";
import type { Archive, Bounds, Model } from "ree-native";

import { formatCount } from "./format";

const ModelScene = gpuView<
  { model: number; hidden: number[]; background: string; yaw: number; pitch: number; distance: number },
  { load: { model: number; bounds: Bounds }; error: { model: number; reason: string } }
>("ree/model", { props: ["model", "hidden", "background", "yaw", "pitch", "distance"], events: ["load", "error"] });

/** Where the camera starts: a little above and to the side, the whole model in view (the renderer's 45° field). */
const START = { yaw: -0.6, pitch: 0.35 };
const DISTANCE_PER_RADIUS = 3;
/** Radians per point dragged. */
const TURN = 0.01;
const PITCH_LIMIT = 1.5;

export function ModelView(props: { archive: Archive; node: number }) {
  const loaded = resource(
    () => ({ archive: props.archive, node: props.node }),
    async ({ archive, node }, { signal: aborted }) => {
      const open = archive.model(node, "standard");
      aborted.addEventListener("abort", () => open.cancel());
      return { node, model: await open.run() };
    },
  );
  // The model of the file shown before is not drawn for this one while it loads.
  const model = (): Model | null => {
    const now = loaded();
    return now && now.node === props.node ? now.model : null;
  };
  const failed = () => loaded.error() !== undefined && !loaded.loading();
  const renderError = signal<string | null>(null);
  effect(() => {
    if (failed()) console.error("model: not loaded", loaded.error());
  });

  return (
    <View class="flex-1 gap-2 px-4 pb-4">
      <If
        when={failed() || renderError() ? null : model()}
        else={
          <View class="flex-1 items-center justify-center">
            <Text class="text-[13px] text-muted-foreground">{failed() || renderError() ? t("preview.modelFailed") : t("browser.loading")}</Text>
          </View>
        }
      >
        {(m) => <Scene model={m()} onError={(reason) => renderError.set(reason)} />}
      </If>
      <If when={failed() ? null : model()}>
        {(m) => (
          <View selectable class="flex-row gap-3">
            <Text class="text-xs text-foreground">{t("preview.meshes", { count: formatCount(m().meshes.length) })}</Text>
            <Text class="text-xs text-muted-foreground">{t("preview.materials", { count: formatCount(m().materials.length) })}</Text>
          </View>
        )}
      </If>
    </View>
  );
}

function Scene(props: { model: Model; onError: (reason: string) => void }) {
  const home = () => ({ ...START, distance: props.model.bounds.radius * DISTANCE_PER_RADIUS });
  const camera = signal(home());
  effect(() => camera.set(home()));
  let drag: { pageX: number; pageY: number; yaw: number; pitch: number } | null = null;
  let lastPress = { time: 0, x: 0, y: 0 };
  return (
    <ModelScene
      class="flex-1 overflow-hidden rounded-md"
      model={props.model.key}
      hidden={[]}
      background={token("background") as string}
      yaw={camera().yaw}
      pitch={camera().pitch}
      distance={camera().distance}
      onError={(event) => {
        console.error("model: not drawn", event.reason);
        props.onError(event.reason);
      }}
      onWheel={(event) => {
        const notches = event.deltaMode === "lines" ? event.delta.y : event.delta.y / 40;
        const radius = props.model.bounds.radius;
        const distance = Math.min(radius * 20, Math.max(radius * 0.6, camera().distance * Math.pow(1.15, notches)));
        camera.set({ ...camera(), distance });
      }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(event) => {
        const now = Date.now();
        const twice = now - lastPress.time < 350 && Math.hypot(event.pageX - lastPress.x, event.pageY - lastPress.y) < 6;
        lastPress = { time: twice ? 0 : now, x: event.pageX, y: event.pageY };
        if (twice) camera.set(home());
        drag = { pageX: event.pageX, pageY: event.pageY, yaw: camera().yaw, pitch: camera().pitch };
        return true;
      }}
      onResponderMove={(event) => {
        if (!drag) return;
        const pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, drag.pitch + (event.pageY - drag.pageY) * TURN));
        camera.set({ ...camera(), yaw: drag.yaw - (event.pageX - drag.pageX) * TURN, pitch });
      }}
      onResponderRelease={() => {
        drag = null;
      }}
    />
  );
}
