"use client";

import { Button } from "@heroui/react";

import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import { useDeleteConfirmation } from "@/hooks/use-delete-confirmation";
import { removeProfilePhoto } from "@/spa/lib/actions-client";

/** Removing the photo clears the stored pointer and deletes an uploaded
 * object, so it confirms through the app's one delete dialog like any other
 * irreversible action. */
export function RemoveProfilePhotoButton() {
  const deletion = useDeleteConfirmation(() => removeProfilePhoto(), {
    fallback: "Couldn't remove your photo. Try again.",
  });

  return (
    <>
      <Button variant="outline" onPress={deletion.open}>
        Remove photo
      </Button>
      <ConfirmDeleteDialog
        noun="photo"
        {...deletion.dialog}
        title="Remove your profile photo?"
        description="This permanently removes your profile photo. Your initials will appear instead."
        confirmLabel="Remove"
      />
    </>
  );
}
