import type { Grocery } from "@family-wall/server/kitchen";
import { ActionIcon, Button, Group, TextInput, Title } from "@mantine/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { addGrocery, clearDoneGroceries, removeGrocery, setGroceryDone } from "./api";

type Props = { items: Grocery[]; large?: boolean };

// The shopping list, on the wall and on the settings page. Tap an item to check it off; tap again to bring it back
export const Groceries = ({ items, large = false }: Props) => {
  const [name, setName] = useState("");
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: (run: () => Promise<Grocery[]>) => run(),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["wall"] }),
  });
  const size = large ? "lg" : "sm";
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
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = name.trim();
          if (!trimmed) return;
          change.mutate(() => addGrocery(trimmed));
          setName("");
        }}
      >
        <Group gap="xs" wrap="nowrap">
          <TextInput size={size} placeholder="Add to the list…" value={name} onChange={(event) => setName(event.currentTarget.value)} style={{ flex: 1 }} />
          <Button size={size} type="submit" disabled={!name.trim()}>
            Add
          </Button>
        </Group>
      </form>
      {change.error && <div className="wall-error">{change.error.message}</div>}
      <div className={large ? "grocery-items grocery-items-large" : "grocery-items"}>
        {items.map((item) => (
          <div key={item.id} className={item.done ? "grocery grocery-done" : "grocery"}>
            <button type="button" className="grocery-name" onClick={() => change.mutate(() => setGroceryDone(item.id, !item.done))}>
              {item.done ? "☑" : "☐"} {item.name}
            </button>
            {!large && (
              <ActionIcon variant="subtle" color="gray" aria-label={`Remove ${item.name}`} onClick={() => change.mutate(() => removeGrocery(item.id))}>
                ×
              </ActionIcon>
            )}
          </div>
        ))}
        {items.length === 0 && <div className="wall-muted">The list is empty.</div>}
      </div>
    </div>
  );
};
