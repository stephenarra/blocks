import dynamic from "next/dynamic";
import { useRouter } from "next/router";

import { api } from "@/utils/api";
import { useEffect } from "react";

const Editor = dynamic(() => import("@/components/editor"), { ssr: false });

export default function EditModel() {
  const router = useRouter();
  const id = router.query.id as string;

  // force only fetch once
  const { data: model, refetch } = api.model.get.useQuery(
    { id },
    { enabled: false }
  );
  useEffect(() => {
    if (id) {
      refetch();
    }
  }, [id, refetch]);

  if (!model) return null;

  return (
    <div className="h-full w-full">
      <Editor model={model} />
    </div>
  );
}
