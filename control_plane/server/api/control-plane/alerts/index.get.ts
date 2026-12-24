import { useDb } from '../../../database'
import { operatorAlertingStatus } from '../../../services/operator-alerts'

export default defineEventHandler(() => operatorAlertingStatus(useDb()))
