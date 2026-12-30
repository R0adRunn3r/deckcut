import {
  MpcFilterBar,
  type MpcFilterProps,
} from "./MpcFilterBar";
import {
  CatalogueFilterBar,
  type CatalogueFilterProps,
} from "./CatalogueFilterBar";
import { UploadLibraryFilterBar, type UploadLibraryFilterProps } from "./UploadLibraryFilterBar";
import { CardbackFilterBar, type CardbackFilterProps } from "./CardbackFilterBar";

export type { MpcFilterProps, CatalogueFilterProps, UploadLibraryFilterProps, CardbackFilterProps };
export type CardArtFilterBarProps =
  | MpcFilterProps
  | CatalogueFilterProps
  | UploadLibraryFilterProps
  | CardbackFilterProps;

export function CardArtFilterBar(props: CardArtFilterBarProps) {
  const { mode } = props;

  if (mode === "mpc") {
    return <MpcFilterBar {...(props as MpcFilterProps)} />;
  }

  if (mode === "catalogue") {
    return <CatalogueFilterBar {...(props as CatalogueFilterProps)} />;
  }

  if (mode === "upload-library") {
    return <UploadLibraryFilterBar {...(props as UploadLibraryFilterProps)} />;
  }

  if (mode === "cardback") {
    return <CardbackFilterBar {...(props as CardbackFilterProps)} />;
  }

  return null;
}
