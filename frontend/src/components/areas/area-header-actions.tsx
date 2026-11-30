"use client";

import { Button, Menu, useOverlayState } from "@heroui/react";
import { CirclePlus, FolderPlus } from "lucide-react";
import { useState, useTransition } from "react";

import { AreaEditRequestDrawer } from "@/components/areas/area-edit-request-drawer";
import { AreaFormDrawer } from "@/components/areas/area-form-drawer";
import { AreaReparentDialog } from "@/components/areas/area-reparent-dialog";
import { ClimbFormDrawer } from "@/components/climbs/climb-form-drawer";
import { ActionsMenu } from "@/components/ui/actions-menu";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import { GENERIC_ERROR_MESSAGE } from "@/lib/action-result";
import type { Area } from "@/lib/catalog-types";
import { requestAreaDelete } from "@/spa/lib/actions-client";
import { useRouter } from "@/spa/lib/navigation";

type AreaHeaderActionsProps = {
  area: Area;
};

/** An area's editor actions. Everything behind the "..." is moderation-gated:
 * applied immediately for an admin, otherwise queued for review. */
export function AreaHeaderActions({ area }: AreaHeaderActionsProps) {
  const router = useRouter();
  const addClimbState = useOverlayState();
  const addSubareaState = useOverlayState();
  const editState = useOverlayState();
  const reparentState = useOverlayState();
  const deleteState = useOverlayState();
  const [pending, startTransition] = useTransition();
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletePendingNotice, setDeletePendingNotice] = useState<string | null>(null);

  function handleDelete() {
    setDeleteError(null);
    startTransition(async () => {
      try {
        const result = await requestAreaDelete(area.id);
        if (!result.ok) {
          setDeleteError(result.error);
          return;
        }
        if (result.value.status === "pending") {
          setDeletePendingNotice(
            "An admin needs to approve this before the area is actually removed.",
          );
          return;
        }
        deleteState.close();
        router.push(area.parentId != null ? `/areas/${area.parentId}` : "/");
      } catch {
        setDeleteError(GENERIC_ERROR_MESSAGE);
      }
    });
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
        <Button size="sm" onPress={addClimbState.open} className="gap-1.5">
          <CirclePlus className="size-4" />
          Add climb
        </Button>
        <Button size="sm" variant="outline" onPress={addSubareaState.open} className="gap-1.5">
          <FolderPlus className="size-4" />
          Add sub-area
        </Button>
        <ActionsMenu
          ariaLabel="Area actions"
          onAction={(key) => {
            if (key === "edit") editState.open();
            if (key === "reparent") reparentState.open();
            if (key === "delete") {
              setDeleteError(null);
              setDeletePendingNotice(null);
              deleteState.open();
            }
          }}
        >
          <Menu.Item id="edit">Request a rename…</Menu.Item>
          <Menu.Item id="reparent">Change parent…</Menu.Item>
          <Menu.Item id="delete">Delete</Menu.Item>
        </ActionsMenu>
      </div>
      <ClimbFormDrawer areaId={area.id} state={addClimbState} />
      <AreaFormDrawer parentId={area.id} state={addSubareaState} />
      <AreaEditRequestDrawer key={area.id} area={area} state={editState} />
      <AreaReparentDialog areaId={area.id} state={reparentState} />
      <ConfirmDeleteDialog
        noun="area"
        state={deleteState}
        onConfirm={handleDelete}
        isPending={pending}
        error={deleteError}
        pendingNotice={deletePendingNotice}
      />
    </>
  );
}
