<script setup lang="ts">
import { ref } from 'vue'
import { IxLineChart } from '@idux/charts'
import type { EChartsType } from 'echarts/core'

const card = ref<HTMLElement>()
const dark = ref(false)
const mounted = ref(true)
let chart!: EChartsType
const rows = ref(4)
const series = () =>
  Array.from({ length: rows.value }, (_, i) => ({
    name: `Series ${i}`,
    data: [3 + i, 10 + i, 5 + i],
  }))
Object.assign(window, {
  showTooltip: (x = 140, y = 45) => chart.dispatchAction({ type: 'showTip', x, y }),
  tooltipChart: () => chart,
})
</script>
<template>
  <main style="min-height: 1800px; padding-top: 30px">
    <button @click="card?.requestFullscreen()">Fullscreen</button>
    <button @click="dark = !dark">Theme</button>
    <button @click="rows = 40">Many rows</button>
    <button @click="rows = 1">One row</button>
    <button @click="mounted = false">Unmount</button>
    <section
      ref="card"
      id="tooltip-card"
      style="
        width: 440px;
        height: 190px;
        overflow: hidden;
        transform: translate(30px, 0);
        background: white;
      "
    >
      <h3 style="margin: 0; height: 40px">Small clipping card</h3>
      <IxLineChart
        v-if="mounted"
        :theme="dark ? 'dark' : 'seer'"
        :categories="['A', 'B', 'C']"
        :series="series()"
        :animation="false"
        :legend="{ show: false }"
        style="height: 150px"
        @ready="chart = $event"
      />
    </section>
    <div id="scroller" style="height: 180px; overflow: auto; margin-top: 60px">
      <div style="height: 900px">Nested scrolling container</div>
    </div>
  </main>
</template>
<style>
#tooltip-card:fullscreen {
  width: 100vw !important;
  height: 100vh !important;
  transform: none !important;
}
</style>
