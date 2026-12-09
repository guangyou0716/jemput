<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import {
  addChild,
  addRoute,
  addStop,
  childrenOnRoute,
  moveStop,
  removeRoute,
  removeStop,
  renameStop,
  setChildActive,
  setRouteSchedule,
  updateChild,
  updateRoute,
  type Direction,
  type Result,
  type Setup
} from '../domain';
import { errorText, t } from '../i18n';

const props = defineProps<{
  setup: Setup;
  /** Creates ids for new routes, stops and children. */
  newId?: () => string;
}>();

const emit = defineEmits<{ change: [setup: Setup] }>();

const setup = shallowRef<Setup>(props.setup);
watch(
  () => props.setup,
  (next) => {
    setup.value = next;
  }
);

const makeId = () => (props.newId ? props.newId() : crypto.randomUUID());

/** Kept as a function so it follows a language switch. */
type Text = () => string;
const message = shallowRef<Text | null>(null);
const messageText = computed(() => message.value?.() ?? '');
const messageKind = ref<'error' | 'info'>('info');

const selectedRouteId = ref<string | null>(setup.value.routes[0]?.id ?? null);
const selectedRoute = computed(
  () => setup.value.routes.find((r) => r.id === selectedRouteId.value) ?? null
);

function directionLabel(d: Direction): string {
  return t(`direction.${d}`);
}

function apply(r: Result<Setup>, success: Text | null): boolean {
  if (r.ok) {
    setup.value = r.value;
    emit('change', r.value);
    message.value = success;
    messageKind.value = 'info';
    return true;
  }
  const error = r.error;
  message.value = () => errorText(error);
  messageKind.value = 'error';
  return false;
}

// Route form
const routeName = ref('');
const routeDirection = ref<Direction>('to_school');
const editingRoute = ref(false);
const editRouteName = ref('');
const editRouteDirection = ref<Direction>('to_school');
const confirmRemoveRoute = ref(false);

function onAddRoute() {
  const id = makeId();
  if (
    apply(
      addRoute(setup.value, { id, name: routeName.value, direction: routeDirection.value }),
      () => t('setup.route_added')
    )
  ) {
    routeName.value = '';
    selectedRouteId.value = id;
    editingRoute.value = false;
  }
}

function startEditRoute() {
  if (!selectedRoute.value) return;
  editRouteName.value = selectedRoute.value.name;
  editRouteDirection.value = selectedRoute.value.direction;
  editDeparture.value = selectedRoute.value.departureTime ?? '';
  editCutoff.value = selectedRoute.value.cutoffMinutes ?? 30;
  editingRoute.value = true;
  confirmRemoveRoute.value = false;
}

const editDeparture = ref('');
const editCutoff = ref<number | string>(30);

function onSaveRoute() {
  if (!selectedRoute.value) return;
  const renamed = updateRoute(setup.value, selectedRoute.value.id, {
    name: editRouteName.value,
    direction: editRouteDirection.value
  });
  if (!renamed.ok) {
    apply(renamed, null);
    return;
  }
  const cutoff = editCutoff.value === '' ? Number.NaN : Number(editCutoff.value);
  const scheduled = setRouteSchedule(renamed.value, selectedRoute.value.id, {
    departureTime: editDeparture.value,
    cutoffMinutes: cutoff
  });
  if (apply(scheduled, () => t('setup.route_saved'))) editingRoute.value = false;
}

function onRemoveRoute() {
  if (!selectedRoute.value) return;
  const name = selectedRoute.value.name;
  if (
    apply(removeRoute(setup.value, selectedRoute.value.id), () =>
      t('setup.route_removed', { name })
    )
  ) {
    selectedRouteId.value = setup.value.routes[0]?.id ?? null;
    confirmRemoveRoute.value = false;
    editingRoute.value = false;
  } else {
    confirmRemoveRoute.value = false;
  }
}

// Stops
const stopName = ref('');
const renamingStopId = ref<string | null>(null);
const renameStopName = ref('');
const stopList = ref<HTMLOListElement | null>(null);

function onAddStop() {
  if (!selectedRoute.value) return;
  if (
    apply(
      addStop(setup.value, selectedRoute.value.id, { id: makeId(), name: stopName.value }),
      () => t('setup.stop_added')
    )
  ) {
    stopName.value = '';
  }
}

function startRenameStop(stopId: string, name: string) {
  renamingStopId.value = stopId;
  renameStopName.value = name;
}

function onRenameStop(stopId: string) {
  if (!selectedRoute.value) return;
  if (
    apply(renameStop(setup.value, selectedRoute.value.id, stopId, renameStopName.value), () =>
      t('setup.stop_renamed')
    )
  ) {
    renamingStopId.value = null;
  }
}

async function onMoveStop(stopId: string, direction: 'up' | 'down') {
  if (!selectedRoute.value) return;
  const stop = selectedRoute.value.stops.find((s) => s.id === stopId);
  if (
    apply(
      moveStop(setup.value, selectedRoute.value.id, stopId, direction),
      stop
        ? () =>
            t(direction === 'up' ? 'setup.stop_moved_up' : 'setup.stop_moved_down', {
              name: stop.name
            })
        : null
    )
  ) {
    // Keep keyboard focus on the moved stop's button (it may now be disabled at an end).
    await nextTick();
    const btn = stopList.value?.querySelector<HTMLButtonElement>(
      `[data-move="${direction}"][data-stop="${CSS.escape(stopId)}"]`
    );
    if (btn && !btn.disabled) btn.focus();
    else
      stopList.value
        ?.querySelector<HTMLButtonElement>(
          `[data-move][data-stop="${CSS.escape(stopId)}"]:not(:disabled)`
        )
        ?.focus();
  }
}

function onRemoveStop(stopId: string) {
  if (!selectedRoute.value) return;
  apply(removeStop(setup.value, selectedRoute.value.id, stopId), () => t('setup.stop_removed'));
}

// Children
const routeChildren = computed(() =>
  selectedRoute.value ? childrenOnRoute(setup.value, selectedRoute.value.id) : []
);
const childName = ref('');
const childStopId = ref('');
const editingChildId = ref<string | null>(null);
const editChildName = ref('');
const editChildRouteId = ref('');
const editChildStopId = ref('');

watch(
  selectedRoute,
  (route) => {
    childStopId.value = route?.stops[0]?.id ?? '';
  },
  { immediate: true }
);

function stopNameOf(routeId: string, stopId: string): string {
  return (
    setup.value.routes.find((r) => r.id === routeId)?.stops.find((s) => s.id === stopId)?.name ??
    stopId
  );
}

function onAddChild() {
  if (!selectedRoute.value) return;
  if (
    apply(
      addChild(setup.value, {
        id: makeId(),
        name: childName.value,
        routeId: selectedRoute.value.id,
        stopId: childStopId.value
      }),
      () => t('setup.child_added')
    )
  ) {
    childName.value = '';
  }
}

function startEditChild(childId: string) {
  const child = setup.value.children.find((c) => c.id === childId);
  if (!child) return;
  editingChildId.value = childId;
  editChildName.value = child.name;
  editChildRouteId.value = child.routeId;
  editChildStopId.value = child.stopId;
}

const editChildStops = computed(
  () => setup.value.routes.find((r) => r.id === editChildRouteId.value)?.stops ?? []
);

function onEditChildRoute() {
  // Moving to another route: preselect its first stop.
  editChildStopId.value = editChildStops.value[0]?.id ?? '';
}

function onSaveChild() {
  if (!editingChildId.value) return;
  const target = setup.value.routes.find((r) => r.id === editChildRouteId.value);
  if (
    apply(
      updateChild(setup.value, editingChildId.value, {
        name: editChildName.value,
        routeId: editChildRouteId.value,
        stopId: editChildStopId.value
      }),
      target
        ? () => t('setup.child_saved_on', { route: target.name })
        : () => t('setup.child_saved')
    )
  ) {
    editingChildId.value = null;
  }
}

function onToggleActive(childId: string, active: boolean) {
  const child = setup.value.children.find((c) => c.id === childId);
  apply(
    setChildActive(setup.value, childId, active),
    child
      ? () =>
          t(active ? 'setup.child_now_active' : 'setup.child_now_inactive', { name: child.name })
      : null
  );
}
</script>

<template>
  <section class="setup" aria-labelledby="setup-title">
    <h1 id="setup-title">{{ t('setup.title') }}</h1>
    <p class="setup__intro">
      {{ t('setup.intro') }}
    </p>

    <p
      v-if="messageText"
      class="message"
      :class="{ 'message--error': messageKind === 'error' }"
      :role="messageKind === 'error' ? 'alert' : 'status'"
      data-testid="setup-message"
    >
      {{ messageText }}
    </p>

    <section class="card" aria-labelledby="routes-title">
      <h2 id="routes-title">{{ t('setup.routes') }}</h2>
      <ul v-if="setup.routes.length" class="route-list" :aria-label="t('setup.routes')">
        <li v-for="r in setup.routes" :key="r.id">
          <button
            type="button"
            class="route-choice"
            :aria-pressed="r.id === selectedRouteId"
            :data-testid="`route-${r.id}`"
            @click="
              selectedRouteId = r.id;
              editingRoute = false;
              confirmRemoveRoute = false;
            "
          >
            <span class="route-choice__name">{{ r.name }}</span>
            <span class="route-choice__meta">
              {{ directionLabel(r.direction) }} ·
              {{ t('setup.stop_count', { n: r.stops.length }) }}
            </span>
          </button>
        </li>
      </ul>
      <p v-else class="muted" data-testid="no-routes">{{ t('setup.no_routes') }}</p>

      <form class="form" aria-labelledby="add-route-title" @submit.prevent="onAddRoute">
        <h3 id="add-route-title">{{ t('setup.add_route_title') }}</h3>
        <div class="field">
          <label for="new-route-name">{{ t('setup.route_name') }}</label>
          <input
            id="new-route-name"
            v-model="routeName"
            type="text"
            autocomplete="off"
            maxlength="60"
          />
        </div>
        <div class="field">
          <label for="new-route-direction">{{ t('setup.direction') }}</label>
          <select id="new-route-direction" v-model="routeDirection">
            <option value="to_school">{{ directionLabel('to_school') }}</option>
            <option value="to_home">{{ directionLabel('to_home') }}</option>
          </select>
        </div>
        <button type="submit" class="btn btn--primary" data-testid="add-route">
          {{ t('setup.add_route') }}
        </button>
      </form>
    </section>

    <template v-if="selectedRoute">
      <section class="card" aria-labelledby="route-detail-title" data-testid="route-detail">
        <h2 id="route-detail-title">{{ selectedRoute.name }}</h2>
        <p class="muted">{{ directionLabel(selectedRoute.direction) }}</p>
        <p class="muted" data-testid="route-schedule">
          <template v-if="selectedRoute.departureTime">
            {{
              t('setup.schedule', {
                departure: selectedRoute.departureTime,
                minutes: selectedRoute.cutoffMinutes ?? 30
              })
            }}
          </template>
          <template v-else>{{ t('setup.no_departure') }}</template>
        </p>

        <div v-if="!editingRoute" class="row">
          <button type="button" class="btn" data-testid="edit-route" @click="startEditRoute">
            {{ t('setup.edit_route') }}
          </button>
          <button
            v-if="!confirmRemoveRoute"
            type="button"
            class="btn btn--danger"
            data-testid="remove-route"
            @click="confirmRemoveRoute = true"
          >
            {{ t('setup.remove_route') }}
          </button>
        </div>
        <div v-if="confirmRemoveRoute" class="confirm" data-testid="confirm-remove-route">
          <p>{{ t('setup.confirm_remove_route', { name: selectedRoute.name }) }}</p>
          <div class="row">
            <button
              type="button"
              class="btn btn--danger"
              data-testid="confirm-remove-route-yes"
              @click="onRemoveRoute"
            >
              {{ t('setup.yes_remove_route') }}
            </button>
            <button type="button" class="btn" @click="confirmRemoveRoute = false">
              {{ t('common.cancel') }}
            </button>
          </div>
        </div>

        <form
          v-if="editingRoute"
          class="form"
          aria-labelledby="edit-route-title"
          @submit.prevent="onSaveRoute"
        >
          <h3 id="edit-route-title">{{ t('setup.edit_route') }}</h3>
          <div class="field">
            <label for="edit-route-name">{{ t('setup.route_name') }}</label>
            <input
              id="edit-route-name"
              v-model="editRouteName"
              type="text"
              autocomplete="off"
              maxlength="60"
            />
          </div>
          <div class="field">
            <label for="edit-route-direction">{{ t('setup.direction') }}</label>
            <select id="edit-route-direction" v-model="editRouteDirection">
              <option value="to_school">{{ directionLabel('to_school') }}</option>
              <option value="to_home">{{ directionLabel('to_home') }}</option>
            </select>
          </div>
          <div class="field">
            <label for="edit-route-departure">{{ t('setup.departure') }}</label>
            <input id="edit-route-departure" v-model="editDeparture" type="time" />
            <p class="muted">{{ t('setup.departure_help') }}</p>
          </div>
          <div class="field">
            <label for="edit-route-cutoff">{{ t('setup.cutoff') }}</label>
            <input
              id="edit-route-cutoff"
              v-model="editCutoff"
              type="number"
              inputmode="numeric"
              min="0"
              max="240"
              step="1"
            />
          </div>
          <div class="row">
            <button type="submit" class="btn btn--primary" data-testid="save-route">
              {{ t('setup.save_route') }}
            </button>
            <button type="button" class="btn" @click="editingRoute = false">
              {{ t('common.cancel') }}
            </button>
          </div>
        </form>

        <h3 id="stops-title">{{ t('setup.stops_title') }}</h3>
        <ol
          v-if="selectedRoute.stops.length"
          ref="stopList"
          class="stops"
          aria-labelledby="stops-title"
        >
          <li
            v-for="(s, i) in selectedRoute.stops"
            :key="s.id"
            class="stop"
            :data-testid="`stop-${s.id}`"
          >
            <template v-if="renamingStopId !== s.id">
              <span class="stop__name">{{ i + 1 }}. {{ s.name }}</span>
              <div class="row">
                <button
                  type="button"
                  class="btn btn--icon"
                  :disabled="i === 0"
                  data-move="up"
                  :data-stop="s.id"
                  :aria-label="t('setup.move_up_label', { name: s.name })"
                  @click="onMoveStop(s.id, 'up')"
                >
                  ↑
                </button>
                <button
                  type="button"
                  class="btn btn--icon"
                  :disabled="i === selectedRoute.stops.length - 1"
                  data-move="down"
                  :data-stop="s.id"
                  :aria-label="t('setup.move_down_label', { name: s.name })"
                  @click="onMoveStop(s.id, 'down')"
                >
                  ↓
                </button>
                <button
                  type="button"
                  class="btn"
                  :aria-label="t('setup.rename_label', { name: s.name })"
                  @click="startRenameStop(s.id, s.name)"
                >
                  {{ t('setup.rename') }}
                </button>
                <button
                  type="button"
                  class="btn btn--danger"
                  :aria-label="t('setup.remove_stop_label', { name: s.name })"
                  @click="onRemoveStop(s.id)"
                >
                  {{ t('setup.remove') }}
                </button>
              </div>
            </template>
            <form v-else class="form form--inline" @submit.prevent="onRenameStop(s.id)">
              <div class="field">
                <label :for="`rename-${s.id}`">{{
                  t('setup.new_name_for', { name: s.name })
                }}</label>
                <input
                  :id="`rename-${s.id}`"
                  v-model="renameStopName"
                  type="text"
                  autocomplete="off"
                  maxlength="60"
                />
              </div>
              <div class="row">
                <button type="submit" class="btn btn--primary">{{ t('setup.save_name') }}</button>
                <button type="button" class="btn" @click="renamingStopId = null">
                  {{ t('common.cancel') }}
                </button>
              </div>
            </form>
          </li>
        </ol>
        <p v-else class="muted" data-testid="no-stops">
          {{ t('setup.no_stops') }}
        </p>

        <form
          class="form form--inline"
          aria-labelledby="add-stop-title"
          @submit.prevent="onAddStop"
        >
          <h4 id="add-stop-title" class="visually-hidden">{{ t('setup.add_stop_title') }}</h4>
          <div class="field">
            <label for="new-stop-name">{{ t('setup.new_stop_name') }}</label>
            <input
              id="new-stop-name"
              v-model="stopName"
              type="text"
              autocomplete="off"
              maxlength="60"
            />
          </div>
          <button type="submit" class="btn btn--primary" data-testid="add-stop">
            {{ t('setup.add_stop') }}
          </button>
        </form>
      </section>

      <section class="card" aria-labelledby="children-title">
        <h2 id="children-title">{{ t('setup.children_on', { route: selectedRoute.name }) }}</h2>
        <ul v-if="routeChildren.length" class="children" :aria-label="t('setup.children_list')">
          <li v-for="c in routeChildren" :key="c.id" class="child" :data-testid="`child-${c.id}`">
            <template v-if="editingChildId !== c.id">
              <div class="child__info">
                <span class="child__name">{{ c.name }}</span>
                <span class="muted">
                  {{ stopNameOf(c.routeId, c.stopId)
                  }}<template v-if="!c.active"> · {{ t('setup.inactive') }}</template>
                </span>
              </div>
              <div class="row">
                <button
                  type="button"
                  class="btn"
                  :aria-label="t('setup.edit_child_label', { name: c.name })"
                  @click="startEditChild(c.id)"
                >
                  {{ t('setup.edit') }}
                </button>
                <button
                  type="button"
                  class="btn"
                  :aria-label="
                    t('setup.toggle_label', {
                      action: t(c.active ? 'setup.make_inactive' : 'setup.make_active'),
                      name: c.name
                    })
                  "
                  @click="onToggleActive(c.id, !c.active)"
                >
                  {{ t(c.active ? 'setup.make_inactive' : 'setup.make_active') }}
                </button>
              </div>
            </template>
            <form v-else class="form" @submit.prevent="onSaveChild">
              <div class="field">
                <label :for="`edit-child-name-${c.id}`">{{ t('setup.child_name') }}</label>
                <input
                  :id="`edit-child-name-${c.id}`"
                  v-model="editChildName"
                  type="text"
                  autocomplete="off"
                  maxlength="60"
                />
              </div>
              <div class="field">
                <label :for="`edit-child-route-${c.id}`">{{ t('setup.route') }}</label>
                <select
                  :id="`edit-child-route-${c.id}`"
                  v-model="editChildRouteId"
                  @change="onEditChildRoute"
                >
                  <option v-for="r in setup.routes" :key="r.id" :value="r.id">{{ r.name }}</option>
                </select>
              </div>
              <div class="field">
                <label :for="`edit-child-stop-${c.id}`">{{ t('setup.stop') }}</label>
                <select :id="`edit-child-stop-${c.id}`" v-model="editChildStopId">
                  <option v-for="s in editChildStops" :key="s.id" :value="s.id">
                    {{ s.name }}
                  </option>
                </select>
              </div>
              <div class="row">
                <button type="submit" class="btn btn--primary">{{ t('setup.save_child') }}</button>
                <button type="button" class="btn" @click="editingChildId = null">
                  {{ t('common.cancel') }}
                </button>
              </div>
            </form>
          </li>
        </ul>
        <p v-else class="muted" data-testid="no-children">{{ t('setup.no_children') }}</p>

        <form class="form" aria-labelledby="add-child-title" @submit.prevent="onAddChild">
          <h3 id="add-child-title">{{ t('setup.add_child_title') }}</h3>
          <div class="field">
            <label for="new-child-name">{{ t('setup.new_child_name') }}</label>
            <input
              id="new-child-name"
              v-model="childName"
              type="text"
              autocomplete="off"
              maxlength="60"
            />
          </div>
          <div class="field">
            <label for="new-child-stop">{{ t('setup.stop') }}</label>
            <select
              id="new-child-stop"
              v-model="childStopId"
              :disabled="selectedRoute.stops.length === 0"
            >
              <option v-for="s in selectedRoute.stops" :key="s.id" :value="s.id">
                {{ s.name }}
              </option>
            </select>
          </div>
          <button
            type="submit"
            class="btn btn--primary"
            data-testid="add-child"
            :disabled="selectedRoute.stops.length === 0"
          >
            {{ t('setup.add_child') }}
          </button>
          <p v-if="selectedRoute.stops.length === 0" class="muted">
            {{ t('setup.add_stop_first') }}
          </p>
        </form>
      </section>
    </template>
  </section>
</template>

<style scoped>
.setup {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
h1 {
  margin: 0;
  font-size: 1.5rem;
}
h2 {
  margin: 0 0 0.5rem;
  font-size: 1.15rem;
}
h3 {
  margin: 0.75rem 0 0.25rem;
  font-size: 1rem;
}
.setup__intro,
.muted {
  margin: 0;
  color: #4b5563;
}
.card {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 0.75rem;
  padding: 0.75rem;
}
.route-list,
.stops,
.children {
  list-style: none;
  margin: 0 0 0.5rem;
  padding: 0;
}
.route-choice {
  width: 100%;
  min-height: 44px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.1rem;
  text-align: left;
  padding: 0.5rem 0.75rem;
  margin-bottom: 0.4rem;
  border: 1px solid #9ca3af;
  border-radius: 0.5rem;
  background: #fff;
  font: inherit;
  cursor: pointer;
}
.route-choice[aria-pressed='true'] {
  border-color: #0f766e;
  border-width: 2px;
  background: #f0fdfa;
}
.route-choice__name {
  font-weight: 600;
}
.route-choice__meta {
  font-size: 0.85rem;
  color: #4b5563;
}
.form {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-top: 0.5rem;
}
.form--inline {
  align-items: stretch;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}
.field label {
  font-weight: 600;
  font-size: 0.9rem;
}
input,
select {
  min-height: 44px;
  padding: 0.4rem 0.6rem;
  border: 1px solid #6b7280;
  border-radius: 0.5rem;
  font: inherit;
  background: #fff;
  width: 100%;
}
input:focus-visible,
select:focus-visible,
.btn:focus-visible,
.route-choice:focus-visible {
  outline: 3px solid #2563eb;
  outline-offset: 2px;
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  align-items: center;
}
.stop,
.child {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.5rem 0;
  border-bottom: 1px solid #e5e7eb;
}
.stop__name,
.child__name {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.child__info {
  display: flex;
  flex-direction: column;
}
.btn {
  min-height: 44px;
  min-width: 44px;
  padding: 0.5rem 0.9rem;
  border-radius: 0.5rem;
  border: 1px solid #6b7280;
  background: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.btn--primary {
  background: #0f766e;
  border-color: #0f766e;
  color: #fff;
}
.btn--danger {
  color: #991b1b;
  border-color: #b91c1c;
}
.confirm {
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 0.5rem;
  padding: 0.5rem 0.75rem;
  margin-top: 0.5rem;
}
.confirm p {
  margin: 0 0 0.4rem;
}
.message {
  margin: 0;
  padding: 0.6rem 0.75rem;
  border-radius: 0.5rem;
  background: #ecfdf5;
  color: #065f46;
}
.message--error {
  background: #fef2f2;
  color: #991b1b;
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
