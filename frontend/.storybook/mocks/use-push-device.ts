import { useState } from "react";

import type { PushDeviceState } from "@/hooks/use-push-device";
import { PUSH_OFF, type PushChoices } from "@/lib/push";

/** Simulate per-device consent without requesting browser permission in the gallery. */
export function usePushDevice(publicKey: string | null) {
  const [state, setState] = useState<PushDeviceState>(publicKey ? "off" : "unconfigured");
  const [choices, setChoices] = useState(PUSH_OFF);
  return {
    choices,
    async updateChoices(next: PushChoices) {
      setChoices(next);
      return null;
    },
    state,
    async enable() {
      setState("on");
      return { ok: true };
    },
    async disable() {
      setState("off");
      return null;
    },
  };
}
