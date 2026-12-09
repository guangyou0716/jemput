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

const message = ref('');
const messageKind = ref<'error' | 'info'>('info');

const selectedRouteId = ref<string | null>(setup.value.routes[0]?.id ?? null);
const selectedRoute = computed(
  () => setup.value.routes.find((r) => r.id === selectedRouteId.value) ?? null
);

const DIRECTION_LABEL: Record<Direction, string> = {
  to_school: 'To school (morning)',
  to_home: 'To home (afternoon)'
};

function apply(r: Result<Setup>, success: string): boolean {
  if (r.ok) {
    setup.value = r.value;
    emit('change', r.value);
    message.value = success;
    messageKind.value = 'info';
    return true;
  }
  message.value = r.error.message;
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
      'Route added.'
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
    apply(renamed, '');
    return;
  }
  const cutoff = editCutoff.value === '' ? Number.NaN : Number(editCutoff.value);
  const scheduled = setRouteSchedule(renamed.value, selectedRoute.value.id, {
    departureTime: editDeparture.value,
    cutoffMinutes: cutoff
  });
  if (apply(scheduled, 'Route saved.')) editingRoute.value = false;
}

function onRemoveRoute() {
  if (!selectedRoute.value) return;
  const name = selectedRoute.value.name;
  if (apply(removeRoute(setup.value, selectedRoute.value.id), `Route "${name}" removed.`)) {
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
      'Stop added.'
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
    apply(
      renameStop(setup.value, selectedRoute.value.id, stopId, renameStopName.value),
      'Stop renamed.'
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
      stop ? `${stop.name} moved ${direction === 'up' ? 'earlier' : 'later'}.` : ''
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
  apply(removeStop(setup.value, selectedRoute.value.id, stopId), 'Stop removed.');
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
      'Child added.'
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
      target ? `Child saved on ${target.name}.` : 'Child saved.'
    )
  ) {
    editingChildId.value = null;
  }
}

function onToggleActive(childId: string, active: boolean) {
  const child = setup.value.children.find((c) => c.id === childId);
  apply(
    setChildActive(setup.value, childId, active),
    child ? `${child.name} is ${active ? 'active' : 'inactive'} for new trips.` : ''
  );
}
</script>

<template>
  <section class="setup" aria-labelledby="setup-title">
    <h1 id="setup-title">Operator setup</h1>
    <p class="setup__intro">
      Routes, stops in driving order, and the children on each route. Use made-up names only.
      Changes apply to trips planned from now on; a trip that already exists keeps its list.
    </p>

    <p
      v-if="message"
      class="message"
      :class="{ 'message--error': messageKind === 'error' }"
      :role="messageKind === 'error' ? 'alert' : 'status'"
      data-testid="setup-message"
    >
      {{ message }}
    </p>

    <section class="card" aria-labelledby="routes-title">
      <h2 id="routes-title">Routes</h2>
      <ul v-if="setup.routes.length" class="route-list" aria-label="Routes">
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
              {{ DIRECTION_LABEL[r.direction] }} · {{ r.stops.length }}
              {{ r.stops.length === 1 ? 'stop' : 'stops' }}
            </span>
          </button>
        </li>
      </ul>
      <p v-else class="muted" data-testid="no-routes">No routes yet. Add the first route below.</p>

      <form class="form" aria-labelledby="add-route-title" @submit.prevent="onAddRoute">
        <h3 id="add-route-title">Add a route</h3>
        <div class="field">
          <label for="new-route-name">Route name</label>
          <input
            id="new-route-name"
            v-model="routeName"
            type="text"
            autocomplete="off"
            maxlength="60"
          />
        </div>
        <div class="field">
          <label for="new-route-direction">Direction</label>
          <select id="new-route-direction" v-model="routeDirection">
            <option value="to_school">{{ DIRECTION_LABEL.to_school }}</option>
            <option value="to_home">{{ DIRECTION_LABEL.to_home }}</option>
          </select>
        </div>
        <button type="submit" class="btn btn--primary" data-testid="add-route">Add route</button>
      </form>
    </section>

    <template v-if="selectedRoute">
      <section class="card" aria-labelledby="route-detail-title" data-testid="route-detail">
        <h2 id="route-detail-title">{{ selectedRoute.name }}</h2>
        <p class="muted">{{ DIRECTION_LABEL[selectedRoute.direction] }}</p>
        <p class="muted" data-testid="route-schedule">
          <template v-if="selectedRoute.departureTime">
            Departs {{ selectedRoute.departureTime }} · parent cut-off
            {{ selectedRoute.cutoffMinutes ?? 30 }} min before
          </template>
          <template v-else>No scheduled departure</template>
        </p>

        <div v-if="!editingRoute" class="row">
          <button type="button" class="btn" data-testid="edit-route" @click="startEditRoute">
            Edit route
          </button>
          <button
            v-if="!confirmRemoveRoute"
            type="button"
            class="btn btn--danger"
            data-testid="remove-route"
            @click="confirmRemoveRoute = true"
          >
            Remove route
          </button>
        </div>
        <div v-if="confirmRemoveRoute" class="confirm" data-testid="confirm-remove-route">
          <p>Remove "{{ selectedRoute.name }}" and its stops?</p>
          <div class="row">
            <button
              type="button"
              class="btn btn--danger"
              data-testid="confirm-remove-route-yes"
              @click="onRemoveRoute"
            >
              Yes, remove route
            </button>
            <button type="button" class="btn" @click="confirmRemoveRoute = false">Cancel</button>
          </div>
        </div>

        <form
          v-if="editingRoute"
          class="form"
          aria-labelledby="edit-route-title"
          @submit.prevent="onSaveRoute"
        >
          <h3 id="edit-route-title">Edit route</h3>
          <div class="field">
            <label for="edit-route-name">Route name</label>
            <input
              id="edit-route-name"
              v-model="editRouteName"
              type="text"
              autocomplete="off"
              maxlength="60"
            />
          </div>
          <div class="field">
            <label for="edit-route-direction">Direction</label>
            <select id="edit-route-direction" v-model="editRouteDirection">
              <option value="to_school">{{ DIRECTION_LABEL.to_school }}</option>
              <option value="to_home">{{ DIRECTION_LABEL.to_home }}</option>
            </select>
          </div>
          <div class="field">
            <label for="edit-route-departure">Scheduled departure (Malaysia time)</label>
            <input id="edit-route-departure" v-model="editDeparture" type="time" />
            <p class="muted">Leave empty if the route has no fixed departure.</p>
          </div>
          <div class="field">
            <label for="edit-route-cutoff"
              >Parent "not riding" cut-off (minutes before departure)</label
            >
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
              Save route
            </button>
            <button type="button" class="btn" @click="editingRoute = false">Cancel</button>
          </div>
        </form>

        <h3 id="stops-title">Stops in driving order</h3>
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
                  :aria-label="`Move ${s.name} earlier`"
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
                  :aria-label="`Move ${s.name} later`"
                  @click="onMoveStop(s.id, 'down')"
                >
                  ↓
                </button>
                <button
                  type="button"
                  class="btn"
                  :aria-label="`Rename stop ${s.name}`"
                  @click="startRenameStop(s.id, s.name)"
                >
                  Rename
                </button>
                <button
                  type="button"
                  class="btn btn--danger"
                  :aria-label="`Remove stop ${s.name}`"
                  @click="onRemoveStop(s.id)"
                >
                  Remove
                </button>
              </div>
            </template>
            <form v-else class="form form--inline" @submit.prevent="onRenameStop(s.id)">
              <div class="field">
                <label :for="`rename-${s.id}`">New name for {{ s.name }}</label>
                <input
                  :id="`rename-${s.id}`"
                  v-model="renameStopName"
                  type="text"
                  autocomplete="off"
                  maxlength="60"
                />
              </div>
              <div class="row">
                <button type="submit" class="btn btn--primary">Save name</button>
                <button type="button" class="btn" @click="renamingStopId = null">Cancel</button>
              </div>
            </form>
          </li>
        </ol>
        <p v-else class="muted" data-testid="no-stops">
          No stops yet. Add the stops in driving order.
        </p>

        <form
          class="form form--inline"
          aria-labelledby="add-stop-title"
          @submit.prevent="onAddStop"
        >
          <h4 id="add-stop-title" class="visually-hidden">Add a stop</h4>
          <div class="field">
            <label for="new-stop-name">New stop name</label>
            <input
              id="new-stop-name"
              v-model="stopName"
              type="text"
              autocomplete="off"
              maxlength="60"
            />
          </div>
          <button type="submit" class="btn btn--primary" data-testid="add-stop">Add stop</button>
        </form>
      </section>

      <section class="card" aria-labelledby="children-title">
        <h2 id="children-title">Children on {{ selectedRoute.name }}</h2>
        <ul v-if="routeChildren.length" class="children" aria-label="Children on this route">
          <li v-for="c in routeChildren" :key="c.id" class="child" :data-testid="`child-${c.id}`">
            <template v-if="editingChildId !== c.id">
              <div class="child__info">
                <span class="child__name">{{ c.name }}</span>
                <span class="muted">
                  {{ stopNameOf(c.routeId, c.stopId)
                  }}<template v-if="!c.active"> · inactive</template>
                </span>
              </div>
              <div class="row">
                <button
                  type="button"
                  class="btn"
                  :aria-label="`Edit child ${c.name}`"
                  @click="startEditChild(c.id)"
                >
                  Edit
                </button>
                <button
                  type="button"
                  class="btn"
                  :aria-label="`${c.active ? 'Make inactive' : 'Make active'}: ${c.name}`"
                  @click="onToggleActive(c.id, !c.active)"
                >
                  {{ c.active ? 'Make inactive' : 'Make active' }}
                </button>
              </div>
            </template>
            <form v-else class="form" @submit.prevent="onSaveChild">
              <div class="field">
                <label :for="`edit-child-name-${c.id}`">Child name</label>
                <input
                  :id="`edit-child-name-${c.id}`"
                  v-model="editChildName"
                  type="text"
                  autocomplete="off"
                  maxlength="60"
                />
              </div>
              <div class="field">
                <label :for="`edit-child-route-${c.id}`">Route</label>
                <select
                  :id="`edit-child-route-${c.id}`"
                  v-model="editChildRouteId"
                  @change="onEditChildRoute"
                >
                  <option v-for="r in setup.routes" :key="r.id" :value="r.id">{{ r.name }}</option>
                </select>
              </div>
              <div class="field">
                <label :for="`edit-child-stop-${c.id}`">Stop</label>
                <select :id="`edit-child-stop-${c.id}`" v-model="editChildStopId">
                  <option v-for="s in editChildStops" :key="s.id" :value="s.id">
                    {{ s.name }}
                  </option>
                </select>
              </div>
              <div class="row">
                <button type="submit" class="btn btn--primary">Save child</button>
                <button type="button" class="btn" @click="editingChildId = null">Cancel</button>
              </div>
            </form>
          </li>
        </ul>
        <p v-else class="muted" data-testid="no-children">No children on this route yet.</p>

        <form class="form" aria-labelledby="add-child-title" @submit.prevent="onAddChild">
          <h3 id="add-child-title">Add a child</h3>
          <div class="field">
            <label for="new-child-name">Child name (made up)</label>
            <input
              id="new-child-name"
              v-model="childName"
              type="text"
              autocomplete="off"
              maxlength="60"
            />
          </div>
          <div class="field">
            <label for="new-child-stop">Stop</label>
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
            Add child
          </button>
          <p v-if="selectedRoute.stops.length === 0" class="muted">
            Add a stop before adding children.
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
