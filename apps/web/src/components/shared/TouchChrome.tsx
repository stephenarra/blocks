import { useEffect } from "react";
import { blocksNativeTouchMenu } from "@/lib/touchChrome";

export function TouchChrome() {
  useEffect(() => {
    const blockNativeMenu = (event: Event) => {
      if (!blocksNativeTouchMenu(event.target)) return;
      event.preventDefault();
    };
    document.addEventListener("contextmenu", blockNativeMenu);
    document.addEventListener("selectstart", blockNativeMenu);
    return () => {
      document.removeEventListener("contextmenu", blockNativeMenu);
      document.removeEventListener("selectstart", blockNativeMenu);
    };
  }, []);

  return null;
}
