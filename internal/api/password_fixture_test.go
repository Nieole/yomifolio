package api

import "golang.org/x/crypto/bcrypt"

// testPasswordHash hashes a seeded test account's password at bcrypt.MinCost. Logging in compares at
// the cost stored in the hash, so a seeded account costs milliseconds where passwordHashCost costs
// most of a second under the race detector. Tests about the cost itself hash with hashPassword.
func testPasswordHash(password string) (string, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.MinCost)
	return string(hash), err
}
