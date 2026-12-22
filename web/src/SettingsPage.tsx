import type { MealKind } from "@family-wall/server/kitchen";
import type { Calendar, Settings } from "@family-wall/server/settings";
import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  ColorInput,
  Container,
  Grid,
  Group,
  Loader,
  SegmentedControl,
  Select,
  TagsInput,
  Stack,
  Switch,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { fetchSettings, fetchWall, saveSettings, setMeal } from "./api";
import { monthDay, weekday } from "./format";
import { Groceries } from "./Groceries";

const PALETTE = ["#3b82f6", "#22c55e", "#f97316", "#a855f7", "#ec4899", "#eab308", "#14b8a6", "#ef4444"];
const ZONES = Intl.supportedValuesOf("timeZone");
const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const newCalendar = (index: number): Calendar => ({
  // Not crypto.randomUUID: it only exists on https or localhost, and Umbrel serves the app over plain http
  id: Math.random().toString(36).slice(2, 10),
  name: "",
  color: PALETTE[index % PALETTE.length] ?? "#3b82f6",
  url: "",
  countdowns: false,
});

const SettingsForm = ({ settings }: { settings: Settings }) => {
  // A board never saved still says UTC; start from this browser's zone instead
  const [form, setForm] = useState<Settings>(() => (settings.timezone === "UTC" && browserZone ? { ...settings, timezone: browserZone } : settings));
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: saveSettings,
    onSuccess: async (saved) => {
      setForm(saved);
      await queryClient.invalidateQueries();
    },
  });
  const setCalendar = (index: number, changes: Partial<Calendar>) =>
    setForm((current) => ({ ...current, calendars: current.calendars.map((calendar, i) => (i === index ? { ...calendar, ...changes } : calendar)) }));

  return (
    <Card withBorder>
      <Stack>
        <Title order={3}>Calendars</Title>
        <Text size="sm" c="dimmed">
          In Google Calendar on a computer, open Settings, pick the calendar under "Settings for my calendars", and copy its "Secret address in
          iCal format". Each person adds their own. The wall checks them every 5 minutes; Google can take a while to publish changes.
        </Text>
        {form.calendars.map((calendar, index) => (
          <Card key={calendar.id} withBorder padding="sm">
            <Stack gap="xs">
              <Group align="end" wrap="nowrap">
                <TextInput label="Name" placeholder="Mom" value={calendar.name} onChange={(event) => setCalendar(index, { name: event.currentTarget.value })} style={{ flex: 1 }} />
                <ColorInput label="Color" value={calendar.color} swatches={PALETTE} onChange={(color) => setCalendar(index, { color })} w={140} />
                <ActionIcon
                  variant="subtle"
                  color="red"
                  size="lg"
                  mb={4}
                  aria-label={`Remove ${calendar.name || "calendar"}`}
                  onClick={() => setForm((current) => ({ ...current, calendars: current.calendars.filter((_, i) => i !== index) }))}
                >
                  ×
                </ActionIcon>
              </Group>
              <TextInput
                label="Secret iCal address"
                placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
                value={calendar.url}
                onChange={(event) => setCalendar(index, { url: event.currentTarget.value })}
              />
              <Switch
                label="Count down to its events (birthdays, holidays, trips)"
                checked={calendar.countdowns}
                onChange={(event) => setCalendar(index, { countdowns: event.currentTarget.checked })}
              />
            </Stack>
          </Card>
        ))}
        <Button variant="default" onClick={() => setForm((current) => ({ ...current, calendars: [...current.calendars, newCalendar(current.calendars.length)] }))}>
          Add a calendar
        </Button>

        <Title order={3} mt="md">
          Wall
        </Title>
        <TextInput label="Title" value={form.title} onChange={(event) => setForm({ ...form, title: event.currentTarget.value })} />
        <Select label="Timezone" searchable data={ZONES} value={form.timezone} onChange={(timezone) => timezone && setForm({ ...form, timezone })} />
        <TextInput
          label="Weather for"
          description={form.latitude !== null && form.place === settings.place ? "Found it." : "A town or zip code; looked up when you save."}
          placeholder="Austin, TX"
          value={form.place}
          onChange={(event) => setForm({ ...form, place: event.currentTarget.value })}
        />
        <TagsInput
          label="Stores"
          description="Each store gets its own shopping list tab. Press Enter after each one."
          placeholder="Costco, Walmart, HEB"
          maxTags={10}
          value={form.stores}
          onChange={(stores) => setForm({ ...form, stores })}
        />
        <Group>
          <div>
            <Text size="sm" fw={500} mb={4}>
              Clock
            </Text>
            <SegmentedControl data={[{ value: "12", label: "12 hour" }, { value: "24", label: "24 hour" }]} value={form.clock} onChange={(clock) => setForm({ ...form, clock: clock as Settings["clock"] })} />
          </div>
          <div>
            <Text size="sm" fw={500} mb={4}>
              Temperature
            </Text>
            <SegmentedControl data={[{ value: "F", label: "°F" }, { value: "C", label: "°C" }]} value={form.unit} onChange={(unit) => setForm({ ...form, unit: unit as Settings["unit"] })} />
          </div>
        </Group>
        {save.error && (
          <Alert color="red" title="Couldn't save">
            <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
              {save.error.message}
            </Text>
          </Alert>
        )}
        <Group justify="end">
          {save.isSuccess && !save.isPending && <Text c="green">Saved</Text>}
          <Button onClick={() => save.mutate(form)} loading={save.isPending}>
            Save
          </Button>
        </Group>
      </Stack>
    </Card>
  );
};

const MealInput = ({ kind, date, meal }: { kind: MealKind; date: string; meal: string }) => {
  const [value, setValue] = useState(meal);
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: () => setMeal(kind, date, value.trim()),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["wall"] }),
  });
  return (
    <TextInput
      placeholder={kind === "lunch" ? "Lunch" : "Dinner"}
      value={value}
      onChange={(event) => setValue(event.currentTarget.value)}
      onBlur={() => value.trim() !== meal && save.mutate()}
      onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      error={save.error?.message}
    />
  );
};

export const SettingsPage = () => {
  const settings = useQuery({ queryKey: ["settings"], queryFn: fetchSettings });
  const wall = useQuery({ queryKey: ["wall"], queryFn: fetchWall, refetchInterval: 60_000 });

  return (
    <Container size="lg" py="lg">
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Family Wall</Title>
          <Button component="a" href="/wall" target="_blank">
            Open the wall
          </Button>
        </Group>
        <Text c="dimmed" size="sm">
          Point the wall screen's browser at <Anchor href="/wall">{`${window.location.origin}/wall`}</Anchor>. It opens without your Umbrel password
          and shows the calendars, weather, meals and groceries, but never the calendar addresses.
        </Text>
        {settings.error && <Alert color="red">{settings.error.message}</Alert>}
        {wall.data && wall.data.calendars.length > 0 && (
          <Group gap="xs">
            {wall.data.calendars.map((calendar) => (
              <Badge key={calendar.id} color={calendar.error ? "red" : calendar.color} variant={calendar.error ? "filled" : "light"} title={calendar.error ?? undefined}>
                {calendar.name}: {calendar.error ? "can't read it" : calendar.fetchedAt ? "ok" : "checking…"}
              </Badge>
            ))}
          </Group>
        )}
        <Grid>
          <Grid.Col span={{ base: 12, md: 7 }}>{settings.data ? <SettingsForm settings={settings.data} /> : <Loader />}</Grid.Col>
          <Grid.Col span={{ base: 12, md: 5 }}>
            <Stack>
              <Card withBorder>
                <Title order={4} mb="xs">
                  Meals this week
                </Title>
                <Stack gap="xs">
                  {wall.data?.dinners.map((dinner, i) => {
                    const lunch = wall.data.lunches[i]?.meal ?? "";
                    return (
                      <div key={dinner.date}>
                        <Text size="sm" fw={500} mb={4}>
                          {weekday(dinner.date, "long")}, {monthDay(dinner.date)}
                        </Text>
                        <Group grow gap="xs">
                          <MealInput key={`lunch-${lunch}`} kind="lunch" date={dinner.date} meal={lunch} />
                          <MealInput key={`dinner-${dinner.meal}`} kind="dinner" date={dinner.date} meal={dinner.meal} />
                        </Group>
                      </div>
                    );
                  })}
                </Stack>
              </Card>
              <Card withBorder>{wall.data && <Groceries items={wall.data.groceries} stores={wall.data.stores} />}</Card>
            </Stack>
          </Grid.Col>
        </Grid>
      </Stack>
    </Container>
  );
};
