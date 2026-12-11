import { useMemo } from "react";
import dynamic from "next/dynamic";
import Head from "next/head";
import { useRouter } from "next/router";
import { Loader2 } from "lucide-react";
import {
  BUILTIN_GAUNTLET_OPPONENTS,
  decodeSceneState,
  extractContraptionAssembly,
  getBuiltinGauntletOpponent,
} from "@blocks/core";
import Layout from "@/components/home/Layout";
import { api } from "@/utils/api";

const BattlePostcard = dynamic(
  () => import("@/components/viewer/BattlePostcard"),
  { ssr: false }
);

export default function BattlePostcardPage() {
  const router = useRouter();
  const id = typeof router.query.id === "string" ? router.query.id : "";
  const otherId =
    typeof router.query.otherId === "string" ? router.query.otherId : "";
  const dateKey =
    typeof router.query.date === "string" ? router.query.date : undefined;

  const presetA = id ? getBuiltinGauntletOpponent(id) : undefined;
  const presetB = otherId ? getBuiltinGauntletOpponent(otherId) : undefined;

  const { data: modelA, isLoading: loadingA } = api.model.get.useQuery(
    { id },
    { enabled: Boolean(id) && !presetA }
  );
  const { data: modelB, isLoading: loadingB } = api.model.get.useQuery(
    { id: otherId },
    { enabled: Boolean(otherId) && !presetB }
  );

  const challenger = useMemo(() => {
    if (presetA) {
      return {
        id: presetA.id,
        name: presetA.name,
        authorName: presetA.authorName,
        assembly: presetA.assembly,
        wires: presetA.wires,
      };
    }
    if (modelA?.data) {
      const scene = decodeSceneState(modelA.data);
      const extracted = extractContraptionAssembly(
        scene,
        modelA.name,
        modelA.authorId ?? undefined
      );
      return {
        id: modelA.id,
        modelId: modelA.id,
        name: modelA.name,
        authorName: modelA.author?.name ?? null,
        assembly: extracted.assembly,
        wires: extracted.wires,
      };
    }
    const fallback = BUILTIN_GAUNTLET_OPPONENTS[0]!;
    return {
      id: fallback.id,
      name: fallback.name,
      authorName: fallback.authorName,
      assembly: fallback.assembly,
      wires: fallback.wires,
    };
  }, [presetA, modelA]);

  const opponent = useMemo(() => {
    if (presetB) {
      return {
        id: presetB.id,
        name: presetB.name,
        authorName: presetB.authorName,
        assembly: presetB.assembly,
        wires: presetB.wires,
      };
    }
    if (modelB?.data) {
      const scene = decodeSceneState(modelB.data);
      const extracted = extractContraptionAssembly(
        scene,
        modelB.name,
        modelB.authorId ?? undefined
      );
      return {
        id: modelB.id,
        modelId: modelB.id,
        name: modelB.name,
        authorName: modelB.author?.name ?? null,
        assembly: extracted.assembly,
        wires: extracted.wires,
      };
    }
    const fallback = BUILTIN_GAUNTLET_OPPONENTS[1]!;
    return {
      id: fallback.id,
      name: fallback.name,
      authorName: fallback.authorName,
      assembly: fallback.assembly,
      wires: fallback.wires,
    };
  }, [presetB, modelB]);

  const isLoading = !router.isReady || loadingA || loadingB;

  return (
    <Layout>
      <Head>
        <title>
          {challenger.name} vs {opponent.name} — Blocks Battle Postcard
        </title>
      </Head>
      <div className="flex w-full flex-1 flex-col">
        {isLoading ? (
          <div
            role="status"
            aria-label="Loading Battle Postcard"
            className="flex w-full flex-1 items-center justify-center bg-slate-950 text-slate-400"
          >
            <Loader2 aria-hidden="true" className="h-7 w-7 animate-spin" />
          </div>
        ) : (
          <BattlePostcard
            dateKey={dateKey}
            challenger={challenger}
            opponent={opponent}
          />
        )}
      </div>
    </Layout>
  );
}
