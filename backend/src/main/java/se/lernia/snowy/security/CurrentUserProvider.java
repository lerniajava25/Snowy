package se.lernia.snowy.security;

public interface CurrentUserProvider {

    CurrentUser requireCurrentUser();
}
