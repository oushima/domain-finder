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
let speedCurrent = 0.9
let energyCurrent = 0.2
let pointerX = 0
let pointerY = 0
let smoothPX = 0
let smoothPY = 0

function onPointerMove(e: PointerEvent): void {
  if (typeof window === 'undefined' || window.innerWidth < 640) return
  pointerX = (e.clientX / window.innerWidth - 0.5) * 2
  pointerY = (e.clientY / window.innerHeight - 0.5) * 2
}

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

  // Rotated print halftone screen angle with subtle organic drift
  const spacing = w < 520 ? 9.5 : 10.5
  const angle = -0.34 + Math.sin(t * 0.35) * 0.045
  const cosA = Math.cos(angle)
  const sinA = Math.sin(angle)

  const cx = w * 0.5 + smoothPX * 22
  const cy = h * 0.45 + smoothPY * 12
  const maxR = Math.min(w * 0.48, h * 0.65)

  // Three fluid orbiting solar lobes creating unmistakable living morphing motion
  const lobe1X = cx + Math.cos(t * 0.95) * maxR * 0.26
  const lobe1Y = cy + Math.sin(t * 0.72) * maxR * 0.18
  const lobe2X = cx + Math.sin(t * 0.82 + 2.1) * maxR * 0.28
  const lobe2Y = cy + Math.cos(t * 0.64 + 1.4) * maxR * 0.2
  const lobe3X = cx + Math.cos(t * 0.58 + 4.2) * maxR * 0.22
  const lobe3Y = cy + Math.sin(t * 0.91 + 3.6) * maxR * 0.16

  const diag = Math.hypot(w, h) * 0.58
  const cols = Math.ceil(diag / spacing)

  for (let gx = -cols; gx <= cols; gx++) {
    for (let gy = -cols; gy <= cols; gy++) {
      const rx = gx * spacing
      const ry = gy * spacing
      const x = cx + rx * cosA - ry * sinA
      const y = cy + rx * sinA + ry * cosA

      if (x < -12 || x > w + 12 || y < -12 || y > h + 12) continue

      const d1 = Math.hypot(x - lobe1X, y - lobe1Y) / (maxR * 0.78)
      const d2 = Math.hypot(x - lobe2X, y - lobe2Y) / (maxR * 0.74)
      const d3 = Math.hypot(x - lobe3X, y - lobe3Y) / (maxR * 0.68)
      const dCenter = Math.hypot(x - cx, y - cy) / maxR

      const field1 = Math.max(0, 1 - d1 * d1)
      const field2 = Math.max(0, 1 - d2 * d2) * 0.78
      const field3 = Math.max(0, 1 - d3 * d3) * 0.55

      // Continuous living halftone wave ripple (amplifies cleanly when scanning)
      const waveAmp = 0.085 + energy * 0.11
      const waveFreq = 5.4 + energy * 3.2
      const ripple =
        Math.sin(dCenter * waveFreq - t * (2.3 + energy * 2.8)) *
        waveAmp *
        Math.max(0, 1 - dCenter * 0.85)

      const edgeMask = Math.max(0, 1 - Math.pow(dCenter / 1.18, 2.1))
      const intensity = Math.min(
        1,
        Math.max(0, (field1 * 0.82 + field2 * 0.62 + field3 * 0.48 + ripple) * edgeMask),
      )

      if (intensity < 0.05) continue

      const radius = Math.min(spacing * 0.47, Math.pow(intensity, 0.84) * spacing * 0.47)
      if (radius < 0.55) continue

      const isDark = document.documentElement.dataset.theme === 'dark'
      let r: number
      let g: number
      let b: number
      if (isDark) {
        const shade = Math.round(115 + (244 - 115) * intensity)
        r = shade
        g = shade
        b = Math.min(255, shade + 2)
      } else {
        const shade = Math.round(92 - (92 - 20) * intensity)
        r = shade
        g = shade
        b = Math.min(255, shade + 3)
      }

      const alpha = Math.min(isDark ? 0.72 : 0.78, intensity * (isDark ? 0.78 : 0.82))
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

  window.addEventListener('pointermove', onPointerMove, { passive: true })

  let lastTime = performance.now()
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - lastTime) / 1000)
    lastTime = now

    const targetSpeed = props.scanning ? 2.4 : props.focused ? 1.35 : 0.92
    const targetEnergy = props.scanning ? 1.0 : props.focused ? 0.35 : 0.15
    speedCurrent += (targetSpeed - speedCurrent) * Math.min(1, dt * 4.5)
    energyCurrent += (targetEnergy - energyCurrent) * Math.min(1, dt * 4.0)
    smoothPX += (pointerX - smoothPX) * Math.min(1, dt * 3.5)
    smoothPY += (pointerY - smoothPY) * Math.min(1, dt * 3.5)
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
  window.removeEventListener('pointermove', onPointerMove)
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
    class="pointer-events-none absolute inset-x-0 top-0 sm:-top-10 flex justify-center overflow-hidden select-none"
    aria-hidden="true"
  >
    <canvas
      ref="canvasRef"
      class="w-[min(780px,100vw)] h-[300px] sm:h-[360px] transition-opacity duration-300"
      :style="{ opacity: compact ? 'calc(var(--sun-opacity) * 0.55)' : 'var(--sun-opacity)' }"
    />
  </div>
</template>
