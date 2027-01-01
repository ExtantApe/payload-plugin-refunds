# Dependency check

- Date: 2027-01-01
- Type: payload-plugin
- Worth an automatic dependency check: yes
- Reason: npm dev and peer dependencies will change with Payload; grouped monthly updates

Monthly, one grouped pull request per ecosystem. The PR runs the tests and the leak check; red never merges.
Deliberate pins (Paper API, Minecraft versions) are excluded. Downloaded test jars are checked by scripts/check-test-jars.sh.
