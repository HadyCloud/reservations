/** Address, in the client's space, of an image of the website's repository (or waiting to be published there). */
export const photoUrl = (slug: string, path: string) =>
  `/app/${slug}/carte/photo?path=${encodeURIComponent(path)}`;
