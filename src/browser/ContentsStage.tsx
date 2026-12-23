// What a file holds, over the browser: the lists and the tree of the inspector with room for their columns, and the media
// of a sound bank.
import { effect, signal, Text, View } from "nsh";
import { t } from "nsh/i18n";

import { Segmented } from "../ui/segmented";
import { contentsLabel, ContentsPane, namesFiles } from "./ContentsView";
import { shownFile } from "./Inspector";
import { SoundBankView } from "./SoundBankView";

/** Wider than this, a name and its value are too far apart to read as one. */
const WIDTH = 1040;

/** File `node`, as the inspector has read it. */
export function ContentsStage(props: { node: number }) {
  /** The inspector follows the row the viewer selects; until it does, it has another file. */
  const file = () => {
    const now = shownFile();
    return now?.node === props.node ? now : null;
  };
  const mode = signal<"content" | "references">("content");
  effect(() => {
    void props.node;
    mode.set("content");
  });
  const contents = () => file()?.contents() ?? null;
  const message = () => {
    const now = file();
    return now?.error() ?? (now == null || now.loading() ? t("browser.loading") : t("viewer.nothing"));
  };
  return (
    // The buttons to the files beside stand clear of the rows.
    <View class="flex-1 items-center px-16 pt-1 pb-4">
      <View class="w-full flex-1" style={{ maxWidth: WIDTH }}>
        <If when={file()?.media()?.kind === "sound"} else={
          <If when={contents()} else={
            <View class="flex-1 items-center justify-center">
              <Text class="text-[13px] text-muted-foreground">{message()}</Text>
            </View>
          }>
            {(now) => (
              <>
                <If when={namesFiles(now())}>
                  <View class="px-4 pb-2">
                    <Segmented
                      label={t("preview.mode")}
                      value={mode()}
                      options={[
                        { value: "content", label: contentsLabel(now()) },
                        { value: "references", label: t("contents.references") },
                      ]}
                      onChange={(next) => mode.set(next)}
                      class="w-44"
                    />
                  </View>
                </If>
                <ContentsPane archive={file()!.archive} contents={now()} references={mode() === "references"} wide />
              </>
            )}
          </If>
        }>
          <SoundBankView archive={file()!.archive} node={props.node} />
        </If>
      </View>
    </View>
  );
}
