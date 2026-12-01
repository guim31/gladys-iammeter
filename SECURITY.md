# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

What the integration handles:

- **Secrets**: the user name and password of the meter web page, stored by
  Gladys in the integration configuration and sent to the meters only, in an
  HTTP basic authentication header. They are never logged.
- **`/data`**: nothing is written there; the meters known to the integration
  are rebuilt from the devices added in Gladys.
- **Network**: plain HTTP requests to the addresses entered in the
  configuration (the local API of the meters has no HTTPS), on the local
  network only. No cloud service is contacted.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and the IAMMETER meters and their firmware.
