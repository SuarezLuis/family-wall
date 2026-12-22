import type { Grocery } from "@family-wall/server/kitchen";
import { ActionIcon, Button, Group, SegmentedControl, TextInput, Title } from "@mantine/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { addGrocery, clearDoneGroceries, removeGrocery, setGroceryDone } from "./api";

type Props = { items: Grocery[]; stores: string[]; large?: boolean };

// The shopping lists, on the wall and on the settings page. Tap an item to check it off; tap again to bring it back.
// A store's tab shows its own items plus the ones with no store; "All" shows everything and adds with no store
export const Groceries = ({ items, stores, large = false }: Props) => {
  const [name, setName] = useState("");
  const [picked, setPicked] = useState("");
  const store = stores.includes(picked) ? picked : "";
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: (run: () => Promise<Grocery[]>) => run(),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["wall"] }),
  });
  const size = large ? "md" : "sm";
  const shown = store ? items.filter((item) => item.store === store || item.store === "") : items;
  const done = items.filter((item) => item.done).length;

  return (
    <div className="groceries">
      <Group justify="space-between" mb="xs">
        {large ? <h2>Groceries</h2> : <Title order={4}>Groceries</Title>}
        {done > 0 && (
          <Button variant="subtle" size={large ? "md" : "xs"} onClick={() => change.mutate(clearDoneGroceries)}>
            Clear {done} checked
          </Button>
        )}
      </Group>
      {stores.length > 0 && <SegmentedControl fullWidth size={large ? "sm" : "xs"} mb="xs" data={[{ value: "", label: "All" }, ...stores]} value={store} onChange={setPicked} />}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = name.trim();
          if (!trimmed) return;
          change.mutate(() => addGrocery(trimmed, store));
          setName("");
        }}
      >
        <Group gap="xs" wrap="nowrap">
          <TextInput size={size} placeholder={store ? `Add to ${store}…` : "Add to the list…"} value={name} onChange={(event) => setName(event.currentTarget.value)} style={{ flex: 1 }} />
          <Button size={size} type="submit" disabled={!name.trim()}>
            Add
          </Button>
        </Group>
      </form>
      {change.error && <div className="wall-error">{change.error.message}</div>}
      <div className={large ? "grocery-items grocery-items-large" : "grocery-items"}>
        {shown.map((item) => (
          <div key={item.id} className={item.done ? "grocery grocery-done" : "grocery"}>
            <button type="button" className="grocery-name" onClick={() => change.mutate(() => setGroceryDone(item.id, !item.done))}>
              {item.done ? "☑" : "☐"} {item.name}
              {!store && item.store && <span className="grocery-store"> · {item.store}</span>}
            </button>
            {!large && (
              <ActionIcon variant="subtle" color="gray" aria-label={`Remove ${item.name}`} onClick={() => change.mutate(() => removeGrocery(item.id))}>
                ×
              </ActionIcon>
            )}
          </div>
        ))}
        {shown.length === 0 && <div className="wall-muted">The list is empty.</div>}
      </div>
    </div>
  );
};
