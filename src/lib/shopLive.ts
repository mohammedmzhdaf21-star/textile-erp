let revision = 0;

export function currentShopRevision() {
  return revision;
}

export function bumpShopRevision() {
  revision += 1;
  return revision;
}
