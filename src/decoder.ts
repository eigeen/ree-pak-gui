import { signal } from "nsh";
import { Desktop, Vgmstream, type VgmstreamInstall } from "ree-native";

export const decoder = signal(Vgmstream.status());
export const version = signal(Vgmstream.version());
export const job = signal<VgmstreamInstall | null>(null);
export const percent = signal(0);
export const decoderError = signal<string | null>(null);
export const busy = signal(false);

export async function manageDecoder(action: "download" | "file" | "remove" | "show") {
  if (busy()) return;
  busy.set(true);
  decoderError.set(null);
  try {
    if (action === "show") return await Desktop.openFolder(Vgmstream.folder());
    if (action === "remove") {
      await Vgmstream.remove();
    } else {
      const file = action === "file" ? await Vgmstream.pickZip() : null;
      if (action === "file" && !file) return;
      const next = Vgmstream.install(file);
      percent.set(0);
      job.set(next);
      await next.run(({ bytesTotal, bytesDone }) => percent.set(bytesTotal ? bytesDone * 100 / bytesTotal : 0));
    }
    version.set(Vgmstream.version());
    decoder.set(Vgmstream.status());
  } catch (reason) {
    console.error("vgmstream", reason);
    decoderError.set(reason instanceof Error ? reason.message : String(reason));
  } finally {
    job.set(null);
    busy.set(false);
  }
}
