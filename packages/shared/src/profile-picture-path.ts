import { apiPath } from "./auth-routes.js";

/**
 * The path of a picture's bytes, such as /api/v1/profile-pictures/<id>/image.
 * In a file of its own, because a person's picture stands on every page and the
 * rules for sending and reviewing one do not: next to them, this one line would
 * bring them all into the web's first load.
 */
export function profilePictureImagePath(pictureId: string): string {
  return apiPath(`/profile-pictures/${pictureId}/image`);
}
