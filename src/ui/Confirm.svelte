<script lang="ts">
  import { studio } from '../app/studio.svelte'
</script>

<!-- A question with a yes and a no, drawn by the app: the browser's own dialog would stop the audio on iOS. -->
{#if studio.question}
  <div class="backdrop">
    <div class="box" role="alertdialog" aria-modal="true" aria-label={studio.question.message}>
      <span class="message">{studio.question.message}</span>
      <button class="btn yes" onclick={() => studio.answerQuestion(true)}>{studio.question.yes}</button>
      <button class="btn cancel" onclick={() => studio.answerQuestion(false)}>CANCEL</button>
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 36;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--gap);
    background: var(--backdrop);
  }
  .box {
    width: min(100%, 320px);
    display: flex;
    flex-direction: column;
    gap: var(--gap);
    padding: 16px;
    background: var(--panel);
    border: 1px solid var(--outline);
    border-radius: var(--radius);
  }
  .message {
    text-align: center;
    font-size: 12px;
    line-height: 1.5;
    color: var(--text-dim);
    padding-bottom: 4px;
  }
  .btn {
    padding: 0 12px;
    font-size: 11px;
    letter-spacing: 0.16em;
  }
  .yes {
    color: var(--rec);
  }
  .cancel {
    background: transparent;
    color: var(--text-dim);
  }
</style>
