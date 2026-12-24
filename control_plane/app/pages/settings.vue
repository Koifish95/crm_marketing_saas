<script setup lang="ts">
import { listenAddress } from '~~/shared/utils/listen'
import type { OperatorAlertingStatus } from '~~/shared/utils/operator-alerts'

useHead({ title: 'Settings' })

const backingUp = ref(false)
const notice = ref('')
const errorMessage = ref('')

const { data: alerting, refresh: refreshAlerting } = await useFetch<OperatorAlertingStatus>('/api/control-plane/alerts')
const testing = ref(false)
const testResult = ref<{ sent: boolean, text: string } | null>(null)

async function sendTestEmail() {
  testing.value = true
  testResult.value = null
  try {
    const result = await $fetch<{ sent: boolean, reason?: string }>('/api/control-plane/alerts/test', { method: 'POST' })
    testResult.value = result.sent
      ? { sent: true, text: 'Test email sent. Check the inbox, and the spam folder.' }
      : { sent: false, text: `Test email not sent: ${result.reason}` }
  } catch (error) {
    testResult.value = { sent: false, text: fetchMessage(error, 'Test email not sent.') }
  } finally {
    testing.value = false
    await refreshAlerting()
  }
}

async function backupRegistry() {
  backingUp.value = true
  errorMessage.value = ''
  notice.value = 'Creating a Control Plane registry snapshot…'
  try {
    const result = await $fetch<{ backup: { zipPath?: string, sqlitePath?: string } }>('/api/control-plane/backup', { method: 'POST' })
    notice.value = `Registry snapshot written. ${result.backup.zipPath || result.backup.sqlitePath || ''}`
  } catch (error) {
    notice.value = ''
    errorMessage.value = fetchMessage(error, 'Control Plane backup failed.')
  } finally {
    backingUp.value = false
  }
}
</script>

<template>
  <main class="page">
    <AppPageHeader title="Settings">
      Operator facts for this Control Plane process. Official operator login is not in this slice. Live DNS/TLS remain external.
    </AppPageHeader>
    <p
      v-if="errorMessage"
      class="action-error"
    >
      {{ errorMessage }}
    </p>
    <p
      v-else-if="notice"
      class="action-status"
    >
      {{ notice }}
    </p>
    <dl class="dl">
      <dt>Listen</dt>
      <dd>{{ listenAddress() }}</dd>
      <dt>Access</dt>
      <dd>Loopback only. Browse http://127.0.0.1:52100. Remote operators SSH-tunnel. Do not set CONTROL_PLANE_ALLOW_REMOTE for daily use.</dd>
      <dt>Docs</dt>
      <dd>See repository docs/11 - sic-operator-guide.md and docs/10 - safety.md.</dd>
    </dl>
    <section
      v-if="alerting"
      class="card"
    >
      <h2>Email alerts</h2>
      <p>
        Checks production every 5 minutes and emails you when a site goes down, a backup fails, a certificate has a problem, or the disk is nearly full. It runs on this server, so it cannot report that the whole server is down.
      </p>
      <dl class="dl">
        <dt>Status</dt>
        <dd>{{ alerting.enabled ? `On. Sent to ${alerting.recipient}` : `Off: ${alerting.offReason}` }}</dd>
        <dt>Last check</dt>
        <dd>{{ alerting.lastCheckAt || 'None yet' }}</dd>
        <dt>Last alert sent</dt>
        <dd>{{ alerting.lastEmailAt || 'None yet' }}</dd>
        <template v-if="alerting.lastSendError">
          <dt>Last send failed</dt>
          <dd>{{ alerting.lastSendError }}. It is tried again at the next check.</dd>
        </template>
      </dl>
      <button
        type="button"
        :disabled="testing"
        @click="sendTestEmail"
      >
        {{ testing ? 'Sending…' : 'Send a test email' }}
      </button>
      <p
        v-if="testResult"
        :class="testResult.sent ? 'action-status' : 'action-error'"
        role="status"
      >
        {{ testResult.text }}
      </p>
    </section>
    <div class="card">
      <p>
        Snapshot the Control Plane sqlite registry (not customer CRM databases). Customer environment backups stay on each environment Backup tab.
      </p>
      <button
        type="button"
        :disabled="backingUp"
        @click="backupRegistry"
      >
        {{ backingUp ? 'Backing up…' : 'Backup Control Plane registry' }}
      </button>
    </div>
  </main>
</template>
