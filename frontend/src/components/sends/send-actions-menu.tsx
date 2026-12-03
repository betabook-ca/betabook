"use client";

import { Menu, useOverlayState } from "@heroui/react";

import { SendFormDrawer } from "@/components/sends/send-form-drawer";
import { ActionsMenu } from "@/components/ui/actions-menu";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import { useDeleteConfirmation } from "@/hooks/use-delete-confirmation";
import type { EditableSend } from "@/lib/logbook-types";
import { deleteSend } from "@/spa/lib/actions-client";

type SendActionsMenuProps = {
  send: EditableSend;
};

export function SendActionsMenu({ send }: SendActionsMenuProps) {
  const editState = useOverlayState();
  const deletion = useDeleteConfirmation(() => deleteSend(send.id));

  return (
    <>
      <ActionsMenu
        ariaLabel="Send actions"
        onAction={(key) => {
          if (key === "edit") editState.open();
          if (key === "delete") {
            deletion.open();
          }
        }}
      >
        <Menu.Item id="edit">Edit</Menu.Item>
        <Menu.Item id="delete">Delete</Menu.Item>
      </ActionsMenu>
      <SendFormDrawer existingSend={send} state={editState} />
      <ConfirmDeleteDialog
        noun="send"
        description={`The send${send.videos?.length ? " and its video links" : ""} will be removed. Your journal entries will remain, and their commentary will keep its current audience.`}
        {...deletion.dialog}
      />
    </>
  );
}
