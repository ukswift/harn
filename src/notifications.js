import { execFile } from "node:child_process";
import { platform, stderr, stdout } from "node:process";
import notifier from "node-notifier";
import { config } from "./config.js";

const appleScriptNotification = [
  "on run argv",
  'display notification (item 1 of argv) with title (item 2 of argv) sound name "default"',
  "end run",
].join("\n");

function reportError(error) {
  const detail = error instanceof Error ? error.message : String(error);
  stderr.write(`Desktop notification failed: ${detail}\n`);
}

export function notify(message = "Assistant response complete") {
  if (config.NOTIFICATION_MODE === "off") return;
  if (config.NOTIFICATION_MODE === "bell") {
    if (stdout.isTTY) stdout.write("\u0007");
    return;
  }

  try {
    if (platform === "darwin") {
      execFile(
        "osascript",
        ["-e", appleScriptNotification, message, "Harn"],
        (error) => {
          if (error) reportError(error);
        },
      );
      return;
    }

    notifier.notify({ title: "Harn", message, sound: true }, (error) => {
      if (error) reportError(error);
    });
  } catch (error) {
    reportError(error);
  }
}
