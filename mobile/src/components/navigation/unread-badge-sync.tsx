import * as Notifications from "expo-notifications"
import { Component } from "react"

type Props = { count: number | undefined }

// UnreadBadgeSync owns the native badge side effect for the tab layouts while
// the generated activity query keeps the unread count subscribed.
export class UnreadBadgeSync extends Component<Props> {
  override componentDidMount(): void {
    this.syncBadge()
  }

  override componentDidUpdate(previous: Props): void {
    if (previous.count !== this.props.count) {
      this.syncBadge()
    }
  }

  override render(): null {
    return null
  }

  private syncBadge(): void {
    const { count } = this.props
    if (count === undefined) {
      return
    }
    void Notifications.setBadgeCountAsync(count).catch(() => undefined)
  }
}
