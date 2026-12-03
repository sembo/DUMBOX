<script lang="ts" module>
  // All icons in one place so the visual design can be swapped later.
  // 24×24 grid, drawn with currentColor.
  const ICONS = {
    rec: '<circle cx="12" cy="12" r="6" fill="currentColor"/>',
    edit: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    hit: '<rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/>',
    erase: '<path d="M8 20h12"/><path d="M4.5 15.5 14 6l5 5-8.5 8.5H8.5z"/><path d="M9 11l5 5"/>',
    mute: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9l5 6M21 9l-5 6"/>',
    solo: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1"/><rect x="17" y="14" width="4" height="6" rx="1"/>',
    play: '<path d="M7 5l12 7-12 7z" fill="currentColor"/>',
    stop: '<rect x="6" y="6" width="12" height="12" fill="currentColor"/>',
    keyboard: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M9 13v6M15 13v6"/><rect x="7" y="5" width="4" height="8" fill="currentColor"/><rect x="13" y="5" width="4" height="8" fill="currentColor"/>',
    minus: '<path d="M5 12h14"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    more: '<circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    metronome: '<path d="M9 21 11 4h2l2 17z"/><path d="M12 16 16 7"/><path d="M7 21h10"/>',
    duplicate: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  } as const
  export type IconName = keyof typeof ICONS
</script>

<script lang="ts">
  let { name, size = 24 }: { name: IconName; size?: number } = $props()
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {@html ICONS[name]}
</svg>
