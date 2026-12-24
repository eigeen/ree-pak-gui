// Over the files named by one whose objects need types to be shown: gets those of the game.
import { Text, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "@/components/ui/button";
import { cancelTypes, getTypes, TYPES_SOURCE, typesDownload, typesError } from "../types";
import { formatSize } from "./format";

export function TypesOffer(props: { game: string }) {
  const download = () => typesDownload(props.game);
  const error = () => typesError(props.game);
  const detail = () => {
    const progress = download()?.progress;
    if (progress) return formatSize(progress.bytesDone);
    return error() ?? t("contents.typesSource", { source: TYPES_SOURCE });
  };
  return (
    <View class="mx-4 mb-3 flex-row items-center gap-3 rounded-lg bg-field px-3 py-2">
      <View class="flex-1 gap-0.5">
        <Text class="text-(length:--text-body) text-foreground">{download() ? t("contents.typesDownloading") : error() ? t("contents.typesFailed") : t("contents.typesOffer")}</Text>
        <Text class={`text-(length:--text-small) line-clamp-2 ${error() ? "text-destructive" : "text-subtle"}`}>{detail()}</Text>
      </View>
      <If when={download()} else={<Button size="sm" variant="outline" onPress={() => void getTypes(props.game)}>{t("contents.typesDownload")}</Button>}>
        <Button size="sm" variant="ghost" onPress={cancelTypes}>{t("export.cancel")}</Button>
      </If>
    </View>
  );
}
