"""Smoke-test a trusted extension on an English Komikku or Mihon test emulator."""
import argparse
import re
import subprocess
import xml.etree.ElementTree as ET


def check(serial, host):
    def adb(*args):
        return subprocess.check_output(["adb", "-s", serial, *args], text=True, timeout=30).strip()

    def screen():
        xml = adb("exec-out", "uiautomator", "dump", "/dev/tty")
        return ET.fromstring(xml.split("</hierarchy>")[0] + "</hierarchy>")

    def find(root, label):
        for node in root.iter("node"):
            if label in (node.get("text"), node.get("content-desc")):
                return node
        raise SystemExit(f"{host} did not show {label!r}")

    def tap(node):
        left, top, right, bottom = map(int, re.findall(r"\d+", node.get("bounds")))
        adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))

    if adb("shell", "getprop", "ro.kernel.qemu") != "1":
        raise SystemExit("Use a dedicated test emulator")
    adb("shell", "am", "force-stop", host)
    adb("shell", "am", "start", "-W", "-n", host + "/eu.kanade.tachiyomi.ui.main.MainActivity")
    tap(find(screen(), "Browse"))
    tap(find(screen(), "Extensions"))
    extensions = screen()
    pid = adb("shell", "pidof", "-s", host)
    log = adb("logcat", "-d", "--pid=" + pid, "-s", "ExtensionLoader")
    if "extension.all.mangamanager isn't trusted" in log:
        raise SystemExit("Trust Manga Manager in the test host before running this check")
    if "Extension load error: Manga Manager" in log:
        if "No registered instance or factory for type class android.content.Context" in log:
            raise SystemExit("Manga Manager failed to load: Injekt has no android.content.Context")
        raise SystemExit("Manga Manager failed to load; inspect ExtensionLoader")
    find(extensions, "Installed")
    tap(find(extensions, "Manga Manager"))
    details = screen()
    for slot in range(1, 6):
        find(details, f"Manga Manager ({slot}) (ALL)")
    tap(find(details, "Settings"))
    settings = screen()
    for label in ("Server URL", "Username", "Password"):
        find(settings, label)
    print("PASS: Manga Manager loaded all five sources and opened source settings")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("serial", help="ADB serial of the test emulator")
    parser.add_argument("--host", choices=("app.komikku", "app.mihon"), default="app.komikku")
    args = parser.parse_args()
    check(args.serial, args.host)
