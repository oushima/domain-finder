<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { MOTION, prefersReducedMotion, springTo } from '../lib/motion'

const props = defineProps<{
  scanning: boolean
  focused: boolean
  compact: boolean
}>()

const canvasRef = ref<HTMLCanvasElement | null>(null)
const wrapRef = ref<HTMLDivElement | null>(null)

let rafId = 0
let phase = 0
let speedCurrent = 0.24
let energyCurrent = 0.0

function drawHalftoneSun(canvas: HTMLCanvasElement, t: number, energy: number): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const rect = canvas.getBoundingClientRect()
  const w = Math.max(240, Math.round(rect.width))
  const h = Math.max(160, Math.round(rect.height))

  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)

  // Rotated fine halftone dot matrix mimicking the Halftone Sun specimen
  const spacing = w < 520 ? 9.5 : 10.5
  const angle = -0.34 // ~ -19.5deg classic print halftone screen angle
  const cosA = Math.cos(angle)
  const sinA = Math.sin(angle)

  const cx = w * 0.5
  const cy = h * 0.44
  const maxR = Math.min(w * 0.46, h * 0.62)

  // Two drifting solar lobes creating an organic fluid sun contour
  const lobe1X = cx - maxR * 0.16 + Math.cos(t * 0.72) * maxR * 0.14
  const lobe1Y = cy - maxR * 0.08 + Math.sin(t * 0.56) * maxR * 0.11
  const lobe2X = cx + maxR * 0.22 + Math.sin(t * 0.64) * maxR * 0.13
  const lobe2Y = cy + maxR * 0.12 + Math.cos(t * 0.48) * maxR * 0.12

  const diag = Math.hypot(w, h) * 0.56
  const cols = Math.ceil(diag / spacing)

  // Color stops from the Halftone Sun specimen: Gold (#FFD23F) -> Solar (#EF6F26) -> Ember (#A32D0C)
  for (let gx = -cols; gx <= cols; gx++) {
    for (let gy = -cols; gy <= cols; gy++) {
      const rx = gx * spacing
      const ry = gy * spacing
      const x = cx + rx * cosA - ry * sinA
      const y = cy + rx * sinA + ry * cosA

      if (x < -12 || x > w + 12 || y < -12 || y > h + 12) continue

      // Organic metaball-like solar field
      const d1 = Math.hypot(x - lobe1X, y - lobe1Y) / (maxR * 0.84)
      const d2 = Math.hypot(x - lobe2X, y - lobe2Y) / (maxR * 0.76)
      const dCenter = Math.hypot(x - cx, y - cy) / maxR

      const field1 = Math.max(0, 1 - d1 * d1)
      const field2 = Math.max(0, 1 - d2 * d2) * 0.82
      const ripple =
        energy > 0.02
          ? Math.sin(dCenter * 9.5 - t * 5.2) * 0.14 * energy * Math.max(0, 1 - dCenter * 0.9)
          : 0

      // Smooth fade at top/bottom/sides so canvas stays clean on neutral light/dark backgrounds
      const edgeMask = Math.max(0, 1 - Math.pow(dCenter / 1.15, 2.2))
      const intensity = Math.min(1, Math.max(0, (field1 + field2 * 0.72 + ripple) * edgeMask))

      if (intensity < 0.05) continue

      const radius = Math.min(spacing * 0.46, Math.pow(intensity, 0.85) * spacing * 0.46)
      if (radius < 0.55) continue

      // Interpolate Halftone Sun palette cleanly based on intensity & lobe proximity
      let r: number
      let g: number
      let b: number
      if (intensity > 0.62) {
        // Golden sun core (#FFD23F -> #EF6F26)
        const k = (intensity - 0.62) / 0.38
        r = Math.round(239 + (255 - 239) * k)
        g = Math.round(111 + (210 - 111) * k)
        b = Math.round(38 + (63 - 38) * k)
      } else {
        // Terracotta halftone dissipation (#A32D0C -> #EF6F26)
        const k = intensity / 0.62
        r = Math.round(163 + (239 - 163) * k)
        g = Math.round(45 + (111 - 45) * k)
        b = Math.round(12 + (38 - 12) * k)
      }

      const alpha = Math.min(0.92, intensity * 0.98)
      ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

onMounted(() => {
  const canvas = canvasRef.value
  if (!canvas) return

  if (prefersReducedMotion()) {
    drawHalftoneSun(canvas, 0.8, 0)
    return
  }

  let lastTime = performance.now()
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - lastTime) / 1000)
    lastTime = now

    const targetSpeed = props.scanning ? 1.55 : props.focused ? 0.52 : 0.24
    const targetEnergy = props.scanning ? 1.0 : props.focused ? 0.25 : 0.0
    speedCurrent += (targetSpeed - speedCurrent) * Math.min(1, dt * 4.5)
    energyCurrent += (targetEnergy - energyCurrent) * Math.min(1, dt * 4.0)
    phase += dt * speedCurrent

    if (!document.hidden) {
      drawHalftoneSun(canvas, phase, energyCurrent)
    }
    rafId = requestAnimationFrame(tick)
  }
  rafId = requestAnimationFrame(tick)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId)
})

watch(
  () => [props.focused, props.compact, props.scanning],
  () => {
    const scale = props.compact ? 0.86 : props.focused || props.scanning ? 1.04 : 1.0
    const y = props.compact ? -32 : 0
    springTo(wrapRef.value, { scale, y }, MOTION.crisp)
  },
)
</script>

<template>
  <div
    ref="wrapRef"
    class="pointer-events-none absolute inset-x-0 -top-10 flex justify-center overflow-hidden select-none"
    aria-hidden="true"
  >
    <canvas
      ref="canvasRef"
      class="w-[min(780px,100vw)] h-[300px] sm:h-[360px] transition-opacity duration-300"
      :style="{ opacity: compact ? 'calc(var(--sun-opacity) * 0.55)' : 'var(--sun-opacity)' }"
    />
  </div>
</template>
