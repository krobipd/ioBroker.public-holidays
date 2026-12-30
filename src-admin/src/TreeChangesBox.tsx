import React from "react";

import { Box, Typography } from "@mui/material";
import { I18n } from "@iobroker/gui-components";

import { listDamage, readCalendarList } from "../../src/lib/holiday-shared.js";
import { displayName, treeChanges } from "./calendar-list";
import { namingContext } from "./naming-context";
import type { Translate } from "./Tiers";

/** Props of the box at the end of the page. */
export interface TreeChangesBoxProps {
  /** The jsonConfig `native` record. */
  data: Record<string, unknown>;
  /** The `native` record as saved. */
  originalData: Record<string, unknown>;
  /** The instance namespace. */
  namespace: string;
  /** `system.config.common.country`. */
  systemCountry: string;
  /** `system.config.common.language`. */
  systemLanguage: string;
}

/**
 * The red box right above the Save button: what saving changes in the object tree — every folder
 * that moves and every folder that goes with a deleted calendar. Empty while nothing changes. Which
 * folders a damaged saved list left behind the page cannot know, so it says what happens to them.
 *
 * @param props the native records and the instance
 */
export function TreeChangesBox(props: TreeChangesBoxProps): React.JSX.Element {
  const { data, originalData, namespace, systemCountry, systemLanguage } = props;
  const t: Translate = (key, ...args) => I18n.t(key, ...args);
  const ctx = React.useMemo(() => namingContext(systemCountry, systemLanguage), [systemCountry, systemLanguage]);
  const original = readCalendarList(originalData) ?? [];
  const { moves, removals } = treeChanges(original, readCalendarList(data) ?? []);
  const damaged = listDamage(originalData).length > 0;
  if (moves.length === 0 && removals.length === 0 && !damaged) {
    return <Box data-testid="tree-changes-none" />;
  }
  return (
    <Box
      sx={{ p: 1.5, border: 1, borderColor: "error.main", borderRadius: 1, maxWidth: 760 }}
      data-testid="tree-changes"
    >
      <Typography
        variant="subtitle2"
        color="error.main"
      >
        {t("ph_tree_title")}
      </Typography>
      {damaged ? <Typography variant="body2">{t("ph_tree_damaged")}</Typography> : null}
      {moves.map(m => (
        <Typography
          key={`m-${m.uid}`}
          variant="body2"
          sx={{ wordBreak: "break-all" }}
        >
          {t("ph_tree_moves", `${namespace}.${m.from}`, `${namespace}.${m.to}`)}
        </Typography>
      ))}
      {removals.map(id => (
        <Typography
          key={`r-${id}`}
          variant="body2"
          sx={{ wordBreak: "break-all" }}
        >
          {t("ph_tree_deleted", `${namespace}.${id}`, displayName(original.find(c => c.id === id) ?? {}, ctx))}
        </Typography>
      ))}
      <Typography
        variant="body2"
        color="text.secondary"
        sx={{ mt: 0.5 }}
      >
        {t("ph_tree_note")}
      </Typography>
    </Box>
  );
}
