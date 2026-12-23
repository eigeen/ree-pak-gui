// A model's preview: one session (the loaded model, its camera and display options) shown either in the inspector or
// in the viewer over the browser. Only one of the two draws at a time, and both draw the same uploaded meshes and textures, so
// going full screen and back neither loads nor uploads anything again. Camera state and visibility outlive texture
// reloads; switching files resets both.
import { computed, effect, gpuView, resource, Scroll, signal, Text, token, untracked, View, type Signal } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import type { Archive, Bounds, MeshInfo, Model, Resolution } from "ree-native";

import { Button } from "@/components/ui/button";
import { Menu, MenuCheckboxItem, MenuContent, MenuLabel, MenuRadioItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { ChevronDown, ChevronRight, Icon } from "@/lib/ui/icons";
import { CheckBox } from "../ui/CheckBox";
import { Sliders } from "../ui/glyphs";
import { closeViewer, currentArchive, viewerState, viewSelected } from "../store";
import { formatCount, unreadableReason } from "./format";
import { createMotionSession, MotionBar, MotionButton, type MotionSession } from "./ModelMotion";

const ModelScene = gpuView<
  {
    model: number; hidden: number[]; wireframe: boolean; grid: boolean; background: string; yaw: number; pitch: number; distance: number;
    motions: number; motion: number; time: number; inPlace: boolean;
  },
  { load: { model: number; bounds: Bounds }; error: { model: number; reason: string }; motionError: { motions: number; reason: string } }
>("ree/model", {
  props: ["model", "hidden", "wireframe", "grid", "background", "yaw", "pitch", "distance", "motions", "motion", "time", "inPlace"],
  events: ["load", "error", "motionError"],
});

const START = { yaw: -0.6, pitch: 0.35, zoom: 3 };
const TURN = 0.01;
const PITCH_LIMIT = 1.5;
type Background = "theme" | "black" | "white";

type Camera = { yaw: number; pitch: number; zoom: number };

/** One model on screen: what loads it, how it is shown, and the camera both views share. */
export interface ModelSession {
  node: number;
  name: string;
  model: () => Model | null;
  failed: () => boolean;
  quality: Signal<Resolution>;
  background: Signal<Background>;
  grid: Signal<boolean>;
  wireframe: Signal<boolean>;
  hidden: Signal<Set<number>>;
  camera: Signal<Camera>;
  renderError: Signal<number | null>;
  motion: MotionSession;
}

/** The inspector's session, which the viewer draws in its place; `null` while it shows no model. */
const inspected = signal<ModelSession | null>(null);

export function ModelView(props: { archive: Archive; node: number }) {
  const quality = signal<Resolution>("standard");
  const background = signal<Background>("theme");
  const grid = signal(false);
  const wireframe = signal(false);
  const hidden = signal(new Set<number>());
  const camera = signal<Camera>(START);
  const renderError = signal<number | null>(null);
  effect(() => {
    void props.node;
    void props.archive;
    renderError.set(null);
    camera.set(START);
    hidden.set(new Set<number>());
  });
  const loaded = resource(
    () => ({ archive: props.archive, node: props.node, resolution: quality() }),
    async ({ archive, node, resolution }, { signal: aborted }) => {
      const open = archive.model(node, resolution);
      aborted.addEventListener("abort", () => open.cancel());
      return { node, model: await open.run() };
    },
  );
  const model = (): Model | null => {
    const now = loaded();
    return now && now.node === props.node ? now.model : null;
  };
  const motion = createMotionSession(() => ({ archive: props.archive, node: props.node }));
  const session = computed<ModelSession>(() => ({
    node: props.node,
    name: props.archive.row(props.node)?.name ?? "",
    model,
    failed: () => (loaded.error() !== undefined && !loaded.loading()) || renderError() === model()?.key,
    quality,
    background,
    grid,
    wireframe,
    hidden,
    camera,
    renderError,
    motion,
  }));
  effect(() => {
    const mine = session();
    inspected.set(mine);
    return () => {
      if (untracked(inspected) === mine) inspected.set(null);
    };
  });
  return (
    <View class="flex-1">
      <View class="flex-1 overflow-hidden rounded-lg bg-field">
        {/* One of the two draws at a time. */}
        <If when={!viewerState()}>
          <ModelCanvas session={session()} class="flex-1" onDoublePress={viewSelected} />
        </If>
      </View>
      <MotionBar session={motion} />
      <ModelBar session={session()} />
    </View>
  );
}

/** Model `node` in the viewer. */
export function ModelStage(props: { node: number }) {
  /** The inspector's session follows the row the viewer selects; until it does, it is of another model. */
  const session = () => {
    const now = inspected();
    return now?.node === props.node ? now : null;
  };
  /** A file that cannot be read has no session, and says why instead. */
  const unreadable = () => {
    const details = currentArchive()?.details(props.node);
    return details && "hash" in details ? unreadableReason(details) : null;
  };
  return (
    <If
      when={session()}
      else={
        <View class="flex-1 items-center justify-center">
          <Text class="text-[13px] text-muted-foreground">{unreadable() ?? t("browser.loading")}</Text>
        </View>
      }
    >
      {(now) => (
        <>
          <ModelCanvas session={now()} class="flex-1" onDoublePress={closeViewer} />
          <View class="px-3">
            <MotionBar session={now().motion} />
            <ModelBar session={now()} />
          </View>
        </>
      )}
    </If>
  );
}

/** Mesh visibility, the material count, reset and the display options. */
function ModelBar(props: { session: ModelSession }) {
  const s = () => props.session;
  const meshes = computed(() => s().model()?.meshes ?? []);
  const materialCount = computed(() => s().model()?.materials.length ?? 0);
  return (
    <View class="h-10 flex-row items-center gap-1">
      {/* First, so its panel opens beside the inspector and leaves the model in sight. */}
      <If when={s().model()?.hasBones}><MotionButton session={s().motion} /></If>
      <MeshMenu meshes={meshes()} hidden={s().hidden()} onChange={(next) => s().hidden.set(next)} />
      <Text class="flex-1 text-xs text-subtle line-clamp-1">{materialCount() === 1 ? t("model.oneMaterial") : t("preview.materials", { count: formatCount(materialCount()) })}</Text>
      <Button variant="ghost" size="sm" onPress={() => s().camera.set(START)}>{t("model.reset")}</Button>
      <Menu>
        <MenuTrigger>
          <Button variant="ghost" size="sm" icon={Sliders} accessibilityLabel={t("model.options")} tooltip={t("model.options")} />
        </MenuTrigger>
        <MenuContent align="end" minWidth={176}>
          <MenuLabel>{t("model.textures")}</MenuLabel>
          <Each of={["standard", "high"] as Resolution[]}>
            {(q) => <MenuRadioItem checked={s().quality() === q()} onSelect={() => s().quality.set(q())}>{t(`model.${q()}`)}</MenuRadioItem>}
          </Each>
          <MenuSeparator />
          <MenuLabel>{t("model.background")}</MenuLabel>
          <Each of={["theme", "black", "white"] as Background[]}>
            {(color) => <MenuRadioItem checked={s().background() === color()} closeOnSelect={false} onSelect={() => s().background.set(color())}>{t(`model.${color()}`)}</MenuRadioItem>}
          </Each>
          <MenuSeparator />
          <MenuCheckboxItem checked={s().wireframe()} closeOnSelect={false} onSelect={() => s().wireframe.set(!s().wireframe())}>{t("model.wireframe")}</MenuCheckboxItem>
          <MenuCheckboxItem checked={s().grid()} closeOnSelect={false} onSelect={() => s().grid.set(!s().grid())}>{t("model.grid")}</MenuCheckboxItem>
          <If when={s().motion.current()}>
            <MenuCheckboxItem checked={s().motion.inPlace()} closeOnSelect={false} onSelect={() => s().motion.inPlace.set(!s().motion.inPlace())}>{t("motion.inPlace")}</MenuCheckboxItem>
          </If>
        </MenuContent>
      </Menu>
    </View>
  );
}

/** The model drawn with the session's camera: a drag turns it, the wheel zooms, a double press calls `onDoublePress`. */
function ModelCanvas(props: { session: ModelSession; class: string; onDoublePress: () => void }) {
  const s = () => props.session;
  let drag: { pageX: number; pageY: number; yaw: number; pitch: number } | null = null;
  // The camera frames the model by height; a view narrower than tall steps back so the sides fit too.
  const narrow = signal(1);
  let lastPress = { time: 0, x: 0, y: 0 };
  return (
    <If when={s().failed() ? null : s().model()} else={
      <View class="flex-1 items-center justify-center">
        <Text class="text-[13px] text-muted-foreground">{s().failed() ? t("preview.modelFailed") : t("browser.loading")}</Text>
      </View>
    }>
      {(m) => (
        <ModelScene
          class={props.class}
          model={m().key}
          hidden={[...s().hidden()]}
          wireframe={s().wireframe()}
          grid={s().grid()}
          background={s().background() === "theme" ? token("background") as string : s().background() === "black" ? "#000000" : "#ffffff"}
          yaw={s().camera().yaw}
          pitch={s().camera().pitch}
          distance={s().camera().zoom * m().bounds.radius * narrow()}
          motions={s().motion.current() ? s().motion.motions()?.key ?? 0 : 0}
          motion={s().motion.current()?.index ?? 0}
          time={s().motion.time()}
          inPlace={s().motion.inPlace()}
          onMotionError={(event) => console.error("model: motion not played", event.reason)}
          onLayout={(event) => {
            const { width, height } = event.bounds.size;
            narrow.set(width > 0 ? Math.max(1, height / width) : 1);
          }}
          onError={(event) => {
            console.error("model: not drawn", event.reason);
            s().renderError.set(event.model);
          }}
          onWheel={(event) => {
            const camera = s().camera();
            const notches = event.deltaMode === "lines" ? event.delta.y : event.delta.y / 40;
            const zoom = Math.min(20, Math.max(0.6, camera.zoom * Math.pow(1.15, notches)));
            s().camera.set({ ...camera, zoom });
          }}
          onStartShouldSetResponder={() => true}
          onResponderGrant={(event) => {
            const now = Date.now();
            const twice = now - lastPress.time < 350 && Math.hypot(event.pageX - lastPress.x, event.pageY - lastPress.y) < 6;
            lastPress = { time: twice ? 0 : now, x: event.pageX, y: event.pageY };
            if (twice) {
              drag = null;
              props.onDoublePress();
              return true;
            }
            drag = { pageX: event.pageX, pageY: event.pageY, yaw: s().camera().yaw, pitch: s().camera().pitch };
            return true;
          }}
          onResponderMove={(event) => {
            if (!drag) return;
            const pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, drag.pitch + (event.pageY - drag.pageY) * TURN));
            s().camera.set({ ...s().camera(), yaw: drag.yaw - (event.pageX - drag.pageX) * TURN, pitch });
          }}
          onResponderRelease={() => { drag = null; }}
        />
      )}
    </If>
  );
}

function grouped(meshes: MeshInfo[]) {
  const groups = new Map<string, MeshInfo[]>();
  for (const mesh of meshes) {
    const match = mesh.name.match(/^(.+?)[_. -]+(sub(?:mesh)?\d+(?:[_. -].*)?)$/i) ?? mesh.name.match(/^(.+?)__(.*)$/);
    const key = match ? match[1].replace(/[_. -]+$/, "") || match[1] : "";
    const name = match ? match[2].replace(/^[_. -]+/, "").trim() || match[2] : mesh.name;
    const rows = groups.get(key) ?? [];
    rows.push({ ...mesh, name });
    groups.set(key, rows);
  }
  return [...groups].map(([key, rows]) => ({ name: key || t("model.other"), rows }));
}

function MeshMenu(props: { meshes: MeshInfo[]; hidden: Set<number>; onChange: (next: Set<number>) => void }) {
  const groups = computed(() => grouped(props.meshes));
  const visibleCount = () => Math.max(0, props.meshes.length - props.hidden.size);
  const collapsed = signal(new Set<string>());
  const toggle = (rows: MeshInfo[]) => {
    const hide = rows.every((m) => !props.hidden.has(m.index));
    const next = new Set(props.hidden);
    for (const m of rows) hide ? next.add(m.index) : next.delete(m.index);
    props.onChange(next);
  };
  return (
    <Menu>
      <MenuTrigger>
        <Button variant="ghost" size="sm" icon={ChevronDown} disabled={!props.meshes.length} accessibilityLabel={t("model.visibility")}>
          {visibleCount() === 1 ? t("model.oneMesh") : t("preview.meshes", { count: formatCount(visibleCount()) })}
        </Button>
      </MenuTrigger>
      <MenuContent align="start" minWidth={252}>
        <View class="flex-row gap-1 px-1 py-1">
          <Button size="sm" variant="ghost" onPress={() => props.onChange(new Set<number>())}>{t("model.show")}</Button>
          <Button size="sm" variant="ghost" onPress={() => props.onChange(new Set(props.meshes.map((m) => m.index)))}>{t("model.hide")}</Button>
        </View>
        <MenuSeparator />
        <Scroll style={{ width: 244, maxHeight: 280 }}>
          <Each of={groups()}>
            {(group) => {
              const visible = () => group().rows.filter((m) => !props.hidden.has(m.index)).length;
              const folded = () => collapsed().has(group().name);
              return (
                <View>
                  <View class="flex-row items-center">
                    <CheckBox label={t("model.toggle", { name: group().name })} checked={visible() === group().rows.length}
                      partial={visible() > 0 && visible() < group().rows.length} onPress={() => toggle(group().rows)} />
                    <BaseButton class="h-7 flex-1 flex-row items-center gap-1 rounded-lg hover:bg-hover active:bg-pressed" onPress={() => {
                      const next = new Set(collapsed());
                      if (!next.delete(group().name)) next.add(group().name);
                      collapsed.set(next);
                    }}>
                      <Icon icon={folded() ? ChevronRight : ChevronDown} size={12} tint={token("muted-foreground") as string} />
                      <Text class="flex-1 text-[13px] font-medium text-foreground line-clamp-1">{group().name}</Text>
                      <Text class="px-2 text-xs text-subtle">{`${visible()}/${group().rows.length}`}</Text>
                    </BaseButton>
                  </View>
                  <If when={!folded()}>
                    <Each of={group().rows}>
                      {(row) => (
                        <View class="flex-row items-center ps-5 pe-2">
                          <CheckBox label={t("model.toggle", { name: row().name })} checked={!props.hidden.has(row().index)} onPress={() => toggle([row()])} />
                          <Text class="flex-1 text-xs text-foreground line-clamp-1">{row().name}</Text>
                        </View>
                      )}
                    </Each>
                  </If>
                </View>
              );
            }}
          </Each>
        </Scroll>
      </MenuContent>
    </Menu>
  );
}
