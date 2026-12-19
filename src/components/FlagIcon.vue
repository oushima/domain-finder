<script setup lang="ts">
export type FlagCode =
  | 'US'
  | 'EU'
  | 'NL'
  | 'JP'
  | 'GB'
  | 'CA'
  | 'AU'
  | 'CH'
  | 'SE'
  | 'NO'
  | 'DK'
  | 'PL'
  | 'CZ'
  | 'HU'
  | 'CN'
  | 'HK'
  | 'SG'
  | 'KR'
  | 'IN'
  | 'BR'
  | 'MX'
  | 'NZ'
  | 'ZA'
  | 'TR'
  | 'IL'
  | 'PH'
  | 'TH'
  | 'ID'

defineProps<{
  code: FlagCode
}>()
</script>

<template>
  <svg
    viewBox="0 0 24 16"
    class="w-[18px] h-[12px] rounded-[3px] shrink-0 shadow-[0_0_0_0.5px_rgba(0,0,0,0.16)] overflow-hidden select-none"
    aria-hidden="true"
  >
    <!-- United States -->
    <g v-if="code === 'US'">
      <rect width="24" height="16" fill="#FFFFFF" />
      <rect y="0" width="24" height="1.23" fill="#B22234" />
      <rect y="2.46" width="24" height="1.23" fill="#B22234" />
      <rect y="4.92" width="24" height="1.23" fill="#B22234" />
      <rect y="7.38" width="24" height="1.23" fill="#B22234" />
      <rect y="9.84" width="24" height="1.23" fill="#B22234" />
      <rect y="12.3" width="24" height="1.23" fill="#B22234" />
      <rect y="14.76" width="24" height="1.24" fill="#B22234" />
      <rect width="10.2" height="8.62" fill="#3C3B6E" />
      <g fill="#FFFFFF">
        <circle cx="1.8" cy="1.8" r="0.5" />
        <circle cx="4.2" cy="1.8" r="0.5" />
        <circle cx="6.6" cy="1.8" r="0.5" />
        <circle cx="8.8" cy="1.8" r="0.5" />
        <circle cx="3" cy="3.6" r="0.5" />
        <circle cx="5.4" cy="3.6" r="0.5" />
        <circle cx="7.8" cy="3.6" r="0.5" />
        <circle cx="1.8" cy="5.4" r="0.5" />
        <circle cx="4.2" cy="5.4" r="0.5" />
        <circle cx="6.6" cy="5.4" r="0.5" />
        <circle cx="8.8" cy="5.4" r="0.5" />
        <circle cx="3" cy="7.1" r="0.5" />
        <circle cx="5.4" cy="7.1" r="0.5" />
        <circle cx="7.8" cy="7.1" r="0.5" />
      </g>
    </g>

    <!-- European Union -->
    <g v-else-if="code === 'EU'">
      <rect width="24" height="16" fill="#003399" />
      <g fill="#FFCC00">
        <circle cx="12" cy="3.1" r="0.72" />
        <circle cx="14.45" cy="3.75" r="0.72" />
        <circle cx="16.25" cy="5.55" r="0.72" />
        <circle cx="16.9" cy="8" r="0.72" />
        <circle cx="16.25" cy="10.45" r="0.72" />
        <circle cx="14.45" cy="12.25" r="0.72" />
        <circle cx="12" cy="12.9" r="0.72" />
        <circle cx="9.55" cy="12.25" r="0.72" />
        <circle cx="7.75" cy="10.45" r="0.72" />
        <circle cx="7.1" cy="8" r="0.72" />
        <circle cx="7.75" cy="5.55" r="0.72" />
        <circle cx="9.55" cy="3.75" r="0.72" />
      </g>
    </g>

    <!-- Netherlands -->
    <g v-else-if="code === 'NL'">
      <rect width="24" height="5.34" fill="#AE1C28" />
      <rect y="5.34" width="24" height="5.33" fill="#FFFFFF" />
      <rect y="10.67" width="24" height="5.33" fill="#21468B" />
    </g>

    <!-- Japan -->
    <g v-else-if="code === 'JP'">
      <rect width="24" height="16" fill="#FFFFFF" />
      <circle cx="12" cy="8" r="4.6" fill="#BC002D" />
    </g>

    <!-- United Kingdom -->
    <g v-else-if="code === 'GB'">
      <rect width="24" height="16" fill="#012169" />
      <path d="M0 0L24 16M24 0L0 16" stroke="#FFFFFF" stroke-width="3.2" />
      <path d="M0 0L24 16M24 0L0 16" stroke="#C8102E" stroke-width="1.4" />
      <path d="M12 0V16M0 8H24" stroke="#FFFFFF" stroke-width="4.6" />
      <path d="M12 0V16M0 8H24" stroke="#C8102E" stroke-width="2.6" />
    </g>

    <!-- Canada -->
    <g v-else-if="code === 'CA'">
      <rect width="24" height="16" fill="#FFFFFF" />
      <rect width="6" height="16" fill="#D80621" />
      <rect x="18" width="6" height="16" fill="#D80621" />
      <path
        d="M12 3.2L13 6L15 5.4L14.2 7.5L16.2 8.2L14.2 9.4L14.6 10.7L12.6 10.3V12.8H11.4V10.3L9.4 10.7L9.8 9.4L7.8 8.2L9.8 7.5L9 5.4L11 6Z"
        fill="#D80621"
      />
    </g>

    <!-- Australia -->
    <g v-else-if="code === 'AU'">
      <rect width="24" height="16" fill="#00008B" />
      <path d="M0 0L11 7.5M11 0L0 7.5" stroke="#FFFFFF" stroke-width="1.6" />
      <path d="M5.5 0V7.5M0 3.75H11" stroke="#FFFFFF" stroke-width="2.4" />
      <path d="M5.5 0V7.5M0 3.75H11" stroke="#FF0000" stroke-width="1.2" />
      <g fill="#FFFFFF">
        <circle cx="5.5" cy="12" r="1.4" />
        <circle cx="18" cy="4" r="0.85" />
        <circle cx="15.5" cy="7.4" r="0.85" />
        <circle cx="20.4" cy="6.8" r="0.85" />
        <circle cx="18.2" cy="11.8" r="0.95" />
        <circle cx="19.3" cy="9" r="0.55" />
      </g>
    </g>

    <!-- Switzerland -->
    <g v-else-if="code === 'CH'">
      <rect width="24" height="16" fill="#D52B1E" />
      <rect x="10.2" y="3.4" width="3.6" height="9.2" fill="#FFFFFF" />
      <rect x="7.4" y="6.2" width="9.2" height="3.6" fill="#FFFFFF" />
    </g>

    <!-- Sweden -->
    <g v-else-if="code === 'SE'">
      <rect width="24" height="16" fill="#006AA7" />
      <rect x="7.2" width="3.2" height="16" fill="#FECC02" />
      <rect y="6.4" width="24" height="3.2" fill="#FECC02" />
    </g>

    <!-- Norway -->
    <g v-else-if="code === 'NO'">
      <rect width="24" height="16" fill="#BA0C2F" />
      <rect x="6.5" width="4.4" height="16" fill="#FFFFFF" />
      <rect y="5.8" width="24" height="4.4" fill="#FFFFFF" />
      <rect x="7.6" width="2.2" height="16" fill="#00205B" />
      <rect y="6.9" width="24" height="2.2" fill="#00205B" />
    </g>

    <!-- Denmark -->
    <g v-else-if="code === 'DK'">
      <rect width="24" height="16" fill="#C60C30" />
      <rect x="7.2" width="2.6" height="16" fill="#FFFFFF" />
      <rect y="6.7" width="24" height="2.6" fill="#FFFFFF" />
    </g>

    <!-- Poland -->
    <g v-else-if="code === 'PL'">
      <rect width="24" height="8" fill="#FFFFFF" />
      <rect y="8" width="24" height="8" fill="#DC143C" />
    </g>

    <!-- Czechia -->
    <g v-else-if="code === 'CZ'">
      <rect width="24" height="8" fill="#FFFFFF" />
      <rect y="8" width="24" height="8" fill="#D7141A" />
      <polygon points="0,0 11.5,8 0,16" fill="#11457E" />
    </g>

    <!-- Hungary -->
    <g v-else-if="code === 'HU'">
      <rect width="24" height="5.34" fill="#CD2A3E" />
      <rect y="5.34" width="24" height="5.33" fill="#FFFFFF" />
      <rect y="10.67" width="24" height="5.33" fill="#436F4D" />
    </g>

    <!-- China -->
    <g v-else-if="code === 'CN'">
      <rect width="24" height="16" fill="#DE2910" />
      <circle cx="4.8" cy="4.8" r="2.1" fill="#FFDE00" />
      <g fill="#FFDE00">
        <circle cx="8.6" cy="2.3" r="0.65" />
        <circle cx="9.8" cy="4.1" r="0.65" />
        <circle cx="9.6" cy="6.4" r="0.65" />
        <circle cx="8.3" cy="8.1" r="0.65" />
      </g>
    </g>

    <!-- Hong Kong -->
    <g v-else-if="code === 'HK'">
      <rect width="24" height="16" fill="#DE2910" />
      <g fill="#FFFFFF">
        <circle cx="12" cy="5.2" r="1.45" />
        <circle cx="14.7" cy="7.1" r="1.45" />
        <circle cx="13.7" cy="10.2" r="1.45" />
        <circle cx="10.3" cy="10.2" r="1.45" />
        <circle cx="9.3" cy="7.1" r="1.45" />
      </g>
    </g>

    <!-- Singapore -->
    <g v-else-if="code === 'SG'">
      <rect width="24" height="8" fill="#EF3340" />
      <rect y="8" width="24" height="8" fill="#FFFFFF" />
      <circle cx="5.2" cy="4" r="2.4" fill="#FFFFFF" />
      <circle cx="6.2" cy="4" r="2.1" fill="#EF3340" />
      <g fill="#FFFFFF">
        <circle cx="8.4" cy="2.6" r="0.45" />
        <circle cx="9.6" cy="3.7" r="0.45" />
        <circle cx="9.1" cy="5.2" r="0.45" />
        <circle cx="7.7" cy="5.2" r="0.45" />
        <circle cx="7.2" cy="3.7" r="0.45" />
      </g>
    </g>

    <!-- South Korea -->
    <g v-else-if="code === 'KR'">
      <rect width="24" height="16" fill="#FFFFFF" />
      <circle cx="12" cy="8" r="3.8" fill="#CD2E3A" />
      <path
        d="M8.2 8A3.8 3.8 0 0 0 15.8 8A1.9 1.9 0 0 1 12 8A1.9 1.9 0 0 0 8.2 8Z"
        fill="#0047A0"
      />
      <path
        d="M4.2 3.2L6.6 5.2M19.8 3.2L17.4 5.2M4.2 12.8L6.6 10.8M19.8 12.8L17.4 10.8"
        stroke="#111111"
        stroke-width="1.3"
      />
    </g>

    <!-- India -->
    <g v-else-if="code === 'IN'">
      <rect width="24" height="5.34" fill="#FF9933" />
      <rect y="5.34" width="24" height="5.33" fill="#FFFFFF" />
      <rect y="10.67" width="24" height="5.33" fill="#138808" />
      <circle cx="12" cy="8" r="2" stroke="#000080" stroke-width="0.7" fill="none" />
      <circle cx="12" cy="8" r="0.5" fill="#000080" />
    </g>

    <!-- Brazil -->
    <g v-else-if="code === 'BR'">
      <rect width="24" height="16" fill="#009B3A" />
      <polygon points="12,2.1 21.3,8 12,13.9 2.7,8" fill="#FEDF00" />
      <circle cx="12" cy="8" r="3.3" fill="#002776" />
      <path d="M9.1 7.2Q12 8.4 14.9 9.2" stroke="#FFFFFF" stroke-width="0.7" fill="none" />
    </g>

    <!-- Mexico -->
    <g v-else-if="code === 'MX'">
      <rect width="8" height="16" fill="#006847" />
      <rect x="8" width="8" height="16" fill="#FFFFFF" />
      <rect x="16" width="8" height="16" fill="#CE1126" />
      <circle cx="12" cy="8" r="1.6" fill="#8B5A2B" />
    </g>

    <!-- New Zealand -->
    <g v-else-if="code === 'NZ'">
      <rect width="24" height="16" fill="#00247D" />
      <path d="M0 0L11 7.5M11 0L0 7.5" stroke="#FFFFFF" stroke-width="1.5" />
      <path d="M5.5 0V7.5M0 3.75H11" stroke="#FFFFFF" stroke-width="2.4" />
      <path d="M5.5 0V7.5M0 3.75H11" stroke="#CC142B" stroke-width="1.2" />
      <g fill="#CC142B" stroke="#FFFFFF" stroke-width="0.35">
        <circle cx="18" cy="4" r="0.95" />
        <circle cx="15.7" cy="7.4" r="0.9" />
        <circle cx="20.2" cy="6.8" r="0.85" />
        <circle cx="18" cy="12" r="1.05" />
      </g>
    </g>

    <!-- South Africa -->
    <g v-else-if="code === 'ZA'">
      <rect width="24" height="8" fill="#DE3831" />
      <rect y="8" width="24" height="8" fill="#002395" />
      <path d="M0 0L10.5 8L0 16M10.5 8H24" stroke="#FFFFFF" stroke-width="4.4" fill="none" />
      <path d="M0 0L10.5 8L0 16M10.5 8H24" stroke="#007A4D" stroke-width="2.6" fill="none" />
      <polygon points="0,2.6 6.8,8 0,13.4" fill="#FFB612" />
      <polygon points="0,4.2 4.8,8 0,11.8" fill="#000000" />
    </g>

    <!-- Turkey -->
    <g v-else-if="code === 'TR'">
      <rect width="24" height="16" fill="#E30A17" />
      <circle cx="10.2" cy="8" r="3.8" fill="#FFFFFF" />
      <circle cx="11.4" cy="8" r="3.1" fill="#E30A17" />
      <polygon
        points="14.5,6.4 15.1,7.6 16.4,7.6 15.4,8.4 15.8,9.6 14.5,8.8 13.3,9.6 13.7,8.4 12.7,7.6 14,7.6"
        fill="#FFFFFF"
      />
    </g>

    <!-- Israel -->
    <g v-else-if="code === 'IL'">
      <rect width="24" height="16" fill="#FFFFFF" />
      <rect y="1.8" width="24" height="2" fill="#0038B8" />
      <rect y="12.2" width="24" height="2" fill="#0038B8" />
      <polygon points="12,5.1 14.5,9.4 9.5,9.4" stroke="#0038B8" stroke-width="0.7" fill="none" />
      <polygon points="12,10.9 14.5,6.6 9.5,6.6" stroke="#0038B8" stroke-width="0.7" fill="none" />
    </g>

    <!-- Philippines -->
    <g v-else-if="code === 'PH'">
      <rect width="24" height="8" fill="#0038A8" />
      <rect y="8" width="24" height="8" fill="#CE1126" />
      <polygon points="0,0 10.5,8 0,16" fill="#FFFFFF" />
      <circle cx="3.8" cy="8" r="1.9" fill="#FCD116" />
    </g>

    <!-- Thailand -->
    <g v-else-if="code === 'TH'">
      <rect width="24" height="2.67" fill="#A51931" />
      <rect y="2.67" width="24" height="2.67" fill="#F4F5F8" />
      <rect y="5.34" width="24" height="5.32" fill="#2D2A4A" />
      <rect y="10.66" width="24" height="2.67" fill="#F4F5F8" />
      <rect y="13.33" width="24" height="2.67" fill="#A51931" />
    </g>

    <!-- Indonesia -->
    <g v-else-if="code === 'ID'">
      <rect width="24" height="8" fill="#CE1126" />
      <rect y="8" width="24" height="8" fill="#FFFFFF" />
    </g>
  </svg>
</template>
