package se.lernia.snowy.notification;

import se.lernia.snowy.security.CurrentUser;

/** Optional integration. When present, it must join the caller transaction, never independently commit. */
public interface NotificationService {
    /**
     * Persist mandatory broadcast notifications for all active users in actor's active organization.
     * Recheck activity and protect the recipient snapshot through transaction completion.
     * Include the creator when eligible. Failures must propagate and roll back all writes.
     * requestId is a server-created BROADCAST request in that organization.
     */
    void createMeasurementNotifications(CurrentUser actor, Long requestId);
}
