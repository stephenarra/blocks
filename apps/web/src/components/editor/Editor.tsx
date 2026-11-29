import { useState } from "react";
import { useRouter } from "next/router";
import { ChevronDown, ChevronLeft, Menu, X } from "lucide-react";

import Users from "@/components/layout/Users";
import { UserDropdown } from "@/components/layout/UserDropdown";
import CanvasControls from "@/components/layout/CanvasControls";
import Controls from "@/components/layout/UndoControls";
import {
  ColorPicker,
  MobileColorPicker,
} from "@/components/layout/ColorPicker";
import { MaterialPicker } from "@/components/layout/MaterialPicker";
import { PartPicker } from "@/components/layout/PartPicker";
import Layers from "@/components/layout/Layers";
import ShareButton from "@/components/shared/ShareButton";
import Scene from "@/components/editor/Scene";
import Link from "next/link";
import { useConnectionStatus, useStore } from "@/stores/editor/useStore";
import { api } from "@/utils/api";

import { EditModal } from "./EditModal";

const Editor = () => {
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const { id, flush } = useStore();
  const connectionStatus = useConnectionStatus();
  const utils = api.useContext();

  const { data: model } = api.model.get.useQuery({ id });

  if (!model) return null;

  const handleBackClick = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    await flush();
    await utils.model.getMine.invalidate();
    await router.push("/dashboard");
  };

  return (
    <>
      <div className="relative flex h-full w-full flex-col">
        {/* Header */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-gray-200 px-4">
          <div className="flex items-center">
            <Link
              href="/dashboard"
              data-testid="back"
              className="mr-4 rounded bg-gray-100 p-2"
              onClick={handleBackClick}
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <div
              data-testid="model-name"
              className="flex cursor-pointer items-center rounded px-2 py-1 hover:bg-gray-100"
              onClick={() => {
                setShowModal(true);
              }}
            >
              <div>{model.name}</div>
              <ChevronDown className="ml-1 h-4 w-4 text-gray-500" />
            </div>
            <div
              data-testid="connection-status"
              className="ml-3 flex items-center gap-1.5 rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600"
              title={`Sync server: ${connectionStatus}`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  connectionStatus === "connected"
                    ? "bg-emerald-500"
                    : connectionStatus === "connecting"
                    ? "animate-pulse bg-amber-400"
                    : "bg-red-500"
                }`}
              />
              <span>
                {connectionStatus === "connected"
                  ? "Connected"
                  : connectionStatus === "connecting"
                  ? "Connecting"
                  : "Offline"}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-6">
              <Users />
              <ShareButton />
              <UserDropdown />
            </div>
          </div>
        </div>

        <div className="relative flex flex-1 overflow-hidden">
          {/* Floating Controls */}
          <div className="absolute right-2 top-2 z-10 bg-white shadow">
            <Controls />
          </div>

          {/* Sidebar */}
          <div className="hidden w-[295px] shrink-0 overflow-auto border-r border-gray-200 lg:block">
            <div className="flex flex-col gap-2 p-2">
              <ColorPicker />
              <PartPicker />
              <MaterialPicker />
              <Layers />
            </div>
          </div>

          {/* Mobile Sidebar */}
          <div className="lg:hidden">
            {mobileMenuOpen && (
              <div className="absolute top-0 bottom-0 left-0 z-20 w-80 overflow-y-auto bg-white shadow lg:hidden">
                <div className="mt-6 flex flex-col gap-4">
                  <PartPicker />
                  <MaterialPicker />
                  <Layers />
                </div>
              </div>
            )}
          </div>

          {/* Main */}
          <div className="relative flex-1">
            <Scene />

            {/* Mode Controls */}
            <div className="absolute left-2 top-2 z-10 rounded bg-white p-1 shadow">
              <CanvasControls />
            </div>
          </div>
        </div>

        {/* Mobile Footer */}
        <div className="flex h-14 shrink-0 items-center justify-between border-t border-gray-200 px-4 lg:hidden">
          <button
            type="button"
            className="inline-flex items-center justify-center rounded-md text-gray-700"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          >
            <span className="sr-only">Open main menu</span>
            {mobileMenuOpen ? (
              <X className="h-6 w-6" aria-hidden="true" />
            ) : (
              <Menu className="h-6 w-6" aria-hidden="true" />
            )}
          </button>
          <Users />
          <MobileColorPicker />
        </div>

        <EditModal
          showModal={showModal}
          setShowModal={setShowModal}
          id={model.id}
          name={model.name || ""}
          onClose={() => {
            setShowModal(false);
          }}
        />
      </div>
    </>
  );
};

export default Editor;
