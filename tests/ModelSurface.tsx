import { gpuView, mount, platform, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

const Scene = gpuView<{ model: number }, { error: { model: number; reason: string } }>(
  "ree/model", { props: ["model"], events: ["error"] },
);

function Probe() {
  const sized = signal(false);
  const result = signal("");
  return (
    <View class="flex-1">
      <Scene
        class="flex-1"
        model={1}
        onLayout={({ bounds }) => {
          if (bounds.size.width && bounds.size.height) sized.set(true);
        }}
        onError={({ model, reason }) => result.set(`${model}: ${reason}`)}
      />
      <Text>{sized() ? "mounted" : ""}</Text>
      <Text>{platform.name}</Text>
      <Text>{result()}</Text>
    </View>
  );
}

mount(() => platform.desktop ? <Window id="main">{Probe}</Window> : <Probe />);
