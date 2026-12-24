"use client";

import { lazy, Suspense, useCallback, useState } from "react";

import { VillageLoading } from "./VillageLoading";
import {
  readStudioQueryRequest,
  readStudioSearchFromLocation,
} from "./studioQuery";
import { readVillageSearchFromLocation } from "./query";

const StudioShell = lazy(() => import("./studio/StudioShell"));
const VillageHud = lazy(() => import("./VillageHud"));

export default function VillageSandbox() {
  const [villageSearch] = useState<string>(() =>
    readVillageSearchFromLocation()
  );
  const [studioSearch, setStudioSearch] = useState<string | null>(() => {
    const request = readStudioQueryRequest(readStudioSearchFromLocation());
    return request.requested ? request.search : null;
  });
  const exitStudio = useCallback(() => setStudioSearch(null), []);

  if (studioSearch !== null) {
    return (
      <Suspense fallback={<VillageLoading />}>
        <StudioShell search={studioSearch} onExit={exitStudio} />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<VillageLoading />}>
      <VillageHud search={villageSearch} />
    </Suspense>
  );
}
