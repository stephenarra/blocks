import dynamic from "next/dynamic";
import { useRouter } from "next/router";

import { api } from "@/utils/api";

const Editor = dynamic(() => import("@/components/editor"), { ssr: false });

export default function EditModel() {
  const router = useRouter();
  const id = router.query.id as string;

  // Stay enabled so a rename can refresh this cache. The editor store only
  // rebuilds when the id changes, so a refetch does not reset the scene.
  const { data: model } = api.model.get.useQuery(
    { id },
    { enabled: Boolean(id), staleTime: Infinity }
  );

  if (!model) return null;

  return (
    <div className="h-full w-full">
      <Editor model={model} />
    </div>
  );
}
