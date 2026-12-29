# Changelog

## [1.59.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.58.0...v1.59.0) (2026-12-29)


### Features

* **banking:** give each fraud report step its own URL (FRONT-2603) (#145) ([00023dd](https://github.com/swan-io/swan-partner-frontend/commit/00023ddb5fefb100267757c423b16e05865c0f2e))
* **banking:** read a saved fraud report with its transactions (FRONT-2445) (#147) ([ea99352](https://github.com/swan-io/swan-partner-frontend/commit/ea993524abb6fd4d32ba8e9ce93f453bfd37e3f3))
* **banking:** reopen a fraud report from its link (FRONT-2607) (#149) ([78cfd07](https://github.com/swan-io/swan-partner-frontend/commit/78cfd070d28229016d18fee61612c226b426aca1))


### Bug Fixes

* **deps:** patch domutils in docs (FRONT-2636) (#148) ([2d8fa65](https://github.com/swan-io/swan-partner-frontend/commit/2d8fa651a29b78580f5d1dbcd2cfdbc1200c882b))

## [1.58.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.57.2...v1.58.0) (2026-12-29)


### Features

* download the GraphQL schemas from the Hive CDN (#143) ([8ffc1bd](https://github.com/swan-io/swan-partner-frontend/commit/8ffc1bd8b22408d5051ad3b117f6fee79f14042b))


### Bug Fixes

* **banking:** add accountMembershipId to the verify email and verify identity login links (#133) ([9cd241a](https://github.com/swan-io/swan-partner-frontend/commit/9cd241a32b1c30562f00c286558264d40b9c987d))
* **docker:** build the server images from the lockfile (#134) ([c869514](https://github.com/swan-io/swan-partner-frontend/commit/c8695141839200fcc2975fab94937d9f13484032))


### Miscellaneous Chores

* **i18n:** update translations (#139) ([a38b3fe](https://github.com/swan-io/swan-partner-frontend/commit/a38b3fec6554e00e395784348c2208be7caa7d44))
* **i18n:** update translations from localazy ([a38b3fe](https://github.com/swan-io/swan-partner-frontend/commit/a38b3fec6554e00e395784348c2208be7caa7d44))


### Continuous Integration

* repin reusable-workflows to v5.11.1 (#140) (26f0587)

## [1.57.2](https://github.com/swan-io/swan-partner-frontend/compare/v1.57.1...v1.57.2) (2026-12-18)


### Bug Fixes

* **server:** set SameSite on the session cookie and require JSON on GraphQL proxies (FRONT-2623) (#129) ([31ccce8](https://github.com/swan-io/swan-partner-frontend/commit/31ccce809a1f925a5b740ffd26ffa8ea1b042d5b))


### Miscellaneous Chores

* **i18n:** update translations (#125) ([1ea85c1](https://github.com/swan-io/swan-partner-frontend/commit/1ea85c19d69966b6bd83155d326ddddd1404a185))
* **i18n:** update translations from localazy ([1ea85c1](https://github.com/swan-io/swan-partner-frontend/commit/1ea85c19d69966b6bd83155d326ddddd1404a185))

## [1.57.1](https://github.com/swan-io/swan-partner-frontend/compare/v1.57.0...v1.57.1) (2026-12-18)


### Bug Fixes

* **server:** cache the expected Swan mode project ID failure instead of retrying it (FRONT-2591) (#128) ([6a2911b](https://github.com/swan-io/swan-partner-frontend/commit/6a2911bb9093c2761ddc2e7c0321a46bce3117e1))
* **server:** log getProjectId failures through the request logger (FRONT-2617) (#126) ([a58b168](https://github.com/swan-io/swan-partner-frontend/commit/a58b1687a98e68c685188d5921f8339f2657798f))


### Continuous Integration

* repin reusable-workflows to v5.10.2 (#124) (2bec6d9)

## [1.57.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.56.0...v1.57.0) (2026-12-16)


### Features

* **banking:** bump Lake to 18.12.0 and align the fraud report page with the final Figma (FRONT-2598) (#119) ([4afa868](https://github.com/swan-io/swan-partner-frontend/commit/4afa8687ca5de956e1af4f0e61c04190332bc56e))
* **onboarding:** use the public portal supporting document operations in the portal and account admin change (FRONT-2507) (#122) ([c31c970](https://github.com/swan-io/swan-partner-frontend/commit/c31c97025129f775375fa69c5dd9ad1d07d832b7))
* **payment:** load the payment page with unauthenticatedMerchantPaymentLink (FRONT-2608) (#121) ([c00d049](https://github.com/swan-io/swan-partner-frontend/commit/c00d04981830bde5e2de84bd79d870d5f1888f7b))


### Bug Fixes

* **banking:** follow PostHog's naming convention for fraud report events (#123) ([29edb88](https://github.com/swan-io/swan-partner-frontend/commit/29edb883b4e1a38533e05a2ee1cd9c5db321e937))


### Miscellaneous Chores

* **banking:** bump Lake to 18.12.1 for the fraud_report event names ([29edb88](https://github.com/swan-io/swan-partner-frontend/commit/29edb883b4e1a38533e05a2ee1cd9c5db321e937))

## [1.56.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.55.0...v1.56.0) (2026-12-15)


### Features

* **banking:** open the fraud report from an account link (FRONT-2446) (#112) ([7f21a98](https://github.com/swan-io/swan-partner-frontend/commit/7f21a9853d0c34fc5ce80293631c2d8d3863af85))
* **onboarding:** use public onboarding supporting document mutations in the documents steps (FRONT-2506) (#114) ([411ede6](https://github.com/swan-io/swan-partner-frontend/commit/411ede637c67a9ce64bc7037355b0cd51589ed5c))


### Bug Fixes

* **deps:** resolve [@swan-io](https://github.com/swan-io) packages from the public npm registry (#110) ([022f4a9](https://github.com/swan-io/swan-partner-frontend/commit/022f4a90cb62b48a9d06883d915d78ab40ced9bf))
* **deps:** upgrade @fastify/middie to fix CVE-2026-133250 and CVE-2026-135205 (FRONT-2593) (#116) ([b6eee30](https://github.com/swan-io/swan-partner-frontend/commit/b6eee300c0642a11d5349d7f5fc14bae48e04a5b))


### Miscellaneous Chores

* **i18n:** update translations (#115) ([8c124e1](https://github.com/swan-io/swan-partner-frontend/commit/8c124e184a7fe856f87811e1e17486dfb20c9c5c))
* **i18n:** update translations (#85) ([b951a55](https://github.com/swan-io/swan-partner-frontend/commit/b951a55c69cd4fc2ff5193c45257dbf5e35b8e47))
* **i18n:** update translations from localazy ([8c124e1](https://github.com/swan-io/swan-partner-frontend/commit/8c124e184a7fe856f87811e1e17486dfb20c9c5c))
* **i18n:** update translations from localazy ([b951a55](https://github.com/swan-io/swan-partner-frontend/commit/b951a55c69cd4fc2ff5193c45257dbf5e35b8e47))


### Continuous Integration

* repin reusable-workflows to v5.10.1 (#117) (94b95b4)

## [1.55.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.54.0...v1.55.0) (2026-12-14)


### Features

* **banking:** add a fraud report tile to the profile page (FRONT-2449) (#106) ([7a3649d](https://github.com/swan-io/swan-partner-frontend/commit/7a3649df2aa7838c0fc1f2c2ca7e1b1d61c2c723))
* **server:** serve each route only on the hosts of the apps using it (FRONT-2543) (#88) ([02376c4](https://github.com/swan-io/swan-partner-frontend/commit/02376c43d401ece3c327fb8d267195e21b8f4132))


### Bug Fixes

* **deps:** upgrade dompurify to fix vulnerability (#109) ([90199c7](https://github.com/swan-io/swan-partner-frontend/commit/90199c767016587ebb6e1e61115699f1a5d0e3f4))

## [1.54.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.53.0...v1.54.0) (2026-12-10)


### Features

* **banking:** send fraud report events to PostHog (FRONT-2472) (#104) ([c99ce7b](https://github.com/swan-io/swan-partner-frontend/commit/c99ce7be40dea0a9492b4fd4c903436b32e97ef3))
* **onboarding:** show a dedicated page when the user is too young to finalize (FRONT-2584) (#101) ([0287d2d](https://github.com/swan-io/swan-partner-frontend/commit/0287d2d192631e32ddc514ba3faefdc230788346))

## [1.53.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.52.1...v1.53.0) (2026-12-10)


### Features

* **banking:** add a Support tab to report a transaction as fraud (FRONT-2448) (#100) ([fcaaacb](https://github.com/swan-io/swan-partner-frontend/commit/fcaaacb897199a8fb05c613a4a53320cecc10ae1))


### Bug Fixes

* **banking:** ask "Are you a legal representative?" on the re-KYC administrator step (FRONT-2583) (#99) ([2fe8ace](https://github.com/swan-io/swan-partner-frontend/commit/2fe8acea1e9c5b2feaf94ecdaf31201e02e2346d))
* **banking:** stop reporting GraphQL network errors as exceptions (FRONT-2585) (#103) ([2bbc35e](https://github.com/swan-io/swan-partner-frontend/commit/2bbc35e46b0d16f5412ddbb5a89cbd4f81486e22))

## [1.52.1](https://github.com/swan-io/swan-partner-frontend/compare/v1.52.0...v1.52.1) (2026-12-09)


### Bug Fixes

* **server:** use the project's OAuth client after V2 onboarding finalization (FRONT-2578) (#97) ([1633014](https://github.com/swan-io/swan-partner-frontend/commit/163301493ca8267da660a6b73bf33cbf0a39e78b))

## [1.52.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.51.0...v1.52.0) (2026-12-09)


### Features

* **banking:** add the fraud report route and page (FRONT-2444) (#90) ([bbef30d](https://github.com/swan-io/swan-partner-frontend/commit/bbef30d61371fc5624931ad9d49f5713469afbfa))
* **banking:** upload and delete fraud report documents through the API (FRONT-2443) (#93) ([89322d5](https://github.com/swan-io/swan-partner-frontend/commit/89322d5514f81e5f477f1ed7e2282d0d44decfdf))


### Bug Fixes

* **onboarding:** stop sending a hidden birth postal code (FRONT-2572) (#96) ([6ed3999](https://github.com/swan-io/swan-partner-frontend/commit/6ed3999fa5642139800b2f0f58c6334a27021718))

## [1.51.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.50.0...v1.51.0) (2026-12-07)


### Features

* **banking:** load reportable transactions for the fraud report picker (FRONT-2439) (#86) ([ece6340](https://github.com/swan-io/swan-partner-frontend/commit/ece63405722ffbcbf327b981d6f08aa689afd75d))


### Bug Fixes

* **banking:** list only joined members as fraud report victims (FRONT-2440) (#83) ([a5d3925](https://github.com/swan-io/swan-partner-frontend/commit/a5d3925431faac05dee0b8bd60164da905164994))
* **deps:** upgrade vite and patch docs proxy dependencies (FRONT-2529, FRONT-2531) (#87) ([86e13f9](https://github.com/swan-io/swan-partner-frontend/commit/86e13f976bfdee8504265d450f6d825239ea722f))
* **server:** refuse partner requests whose body can't be checked against web banking settings (FRONT-2553) (#91) ([c02b319](https://github.com/swan-io/swan-partner-frontend/commit/c02b3192f6659cbc7dcb8749a92a3f75b1061680))


### Miscellaneous Chores

* update GraphQL schemas for the DisputeCase document collection and purposes (FRONT-2451) (#89) ([c71b258](https://github.com/swan-io/swan-partner-frontend/commit/c71b258a6b0cd48c016573c6a027736943a1bc4a))

## [1.50.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.49.0...v1.50.0) (2026-12-02)


### Features

* apply the new birth date rules in the onboarding and account admin forms (FRONT-2254) (#81) ([764ae05](https://github.com/swan-io/swan-partner-frontend/commit/764ae05167c10e1cf7c2dbd1089a5d6a622c89e1))
* **banking:** add fraud report permissions to the permission matrix (FRONT-2441) (#74) ([9448445](https://github.com/swan-io/swan-partner-frontend/commit/94484458a34ef2d1e624fb2edef65e2c11b12671))
* **banking:** add the fraud report adapter for draft, update and submit (FRONT-2438) (#78) ([cfd9255](https://github.com/swan-io/swan-partner-frontend/commit/cfd9255598929611882fdb2e086755d383c3ef71))
* **banking:** load account members for the fraud report victim step (FRONT-2440) (#82) ([f13f323](https://github.com/swan-io/swan-partner-frontend/commit/f13f323b44586a0bba17c3b02a0e8d705bc97aa9))


### Miscellaneous Chores

* **deps:** bump @swan-io/lake and shared-business to 18.3.0 (FRONT-2403) (#75) ([bcc4db7](https://github.com/swan-io/swan-partner-frontend/commit/bcc4db78dc11d41a0ce9223a243b8d0e642a8f0c))

## [1.49.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.48.0...v1.49.0) (2026-11-24)


### Features

* read Faro environment and collector URL from /env.js (FRONT-2364) (#47) ([cde805e](https://github.com/swan-io/swan-partner-frontend/commit/cde805e7af477126433692fdcf167e0683873544))

## [1.48.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.47.0...v1.48.0) (2026-11-23)


### Features

* add the fraudReporting flag default (FRONT-2405) (#72) ([0e22139](https://github.com/swan-io/swan-partner-frontend/commit/0e22139f81367ef424124dd7111c623cc3c87331))
* **onboarding:** show the documents step in individual onboarding v2 (FRONT-2311) (#70) ([16ffa81](https://github.com/swan-io/swan-partner-frontend/commit/16ffa810dd5f27a8f65058064fb191e025b12a76))


### Miscellaneous Chores

* update GraphQL schemas for DisputeCase (FRONT-2407) (#73) ([6b6c2cf](https://github.com/swan-io/swan-partner-frontend/commit/6b6c2cf400033bf756ecb97554ed2a2248f8e44f))

## [1.47.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.46.4...v1.47.0) (2026-11-19)


### Features

* **banking:** refresh the re-KYC portal layout and remove the intro (FRONT-2380) (#67) ([75ee3a9](https://github.com/swan-io/swan-partner-frontend/commit/75ee3a9b988dbd13222f45e57ad04a3755080707))
* use the shared phone helpers from shared-business (FRONT-2394) (#68) ([45bb4e8](https://github.com/swan-io/swan-partner-frontend/commit/45bb4e87ab18211fc74830c7bba809dd5265fdd0))


### Bug Fixes

* **onboarding:** align legal information fields and bound the registration date (FRONT-2388) (#66) ([356a706](https://github.com/swan-io/swan-partner-frontend/commit/356a706c1961423c725704d44c35033b01311350))


### Continuous Integration

* repin reusable-workflows to v5.6.0 (#64) (dcb32da)

## [1.46.4](https://github.com/swan-io/swan-partner-frontend/compare/v1.46.3...v1.46.4) (2026-11-17)


### Bug Fixes

* **deps:** upgrade systeminformation and joi to patched versions (FRONT-2382) (#63) ([40d132d](https://github.com/swan-io/swan-partner-frontend/commit/40d132d7951c303369b13d07b5029d65081db3fd))


### Continuous Integration

* repin reusable-workflows to v5.2.1 (#59) (da59934)

## [1.46.3](https://github.com/swan-io/swan-partner-frontend/compare/v1.46.2...v1.46.3) (2026-11-13)


### Bug Fixes

* **banking:** show a UBO with no type as missing in the re-KYC ownership step (FRONT-2372) (#57) ([06415b8](https://github.com/swan-io/swan-partner-frontend/commit/06415b8c1abf9e15c22b001f8f8b0c49c259dd41))

## [1.46.2](https://github.com/swan-io/swan-partner-frontend/compare/v1.46.1...v1.46.2) (2026-11-10)


### Bug Fixes

* accept 9-digit Gambian phone numbers (#52) ([12cbe5c](https://github.com/swan-io/swan-partner-frontend/commit/12cbe5c0d915818d82f2cc68ae1a091e10426189))
* **banking:** omit empty UBO birth date from the re-KYC ownership save (FRONT-2371) (#56) ([f95546d](https://github.com/swan-io/swan-partner-frontend/commit/f95546dcb8d9a5c146601d3a155d35bc39682d0d))
* **ci:** run Localazy CLI instead of Docker action in download-translations (#49) (02fde99)
* **deps:** patch brace-expansion, postcss and svgo in docs (FRONT-2349) (#53) ([f4b277d](https://github.com/swan-io/swan-partner-frontend/commit/f4b277dc95663dc56e12438f91c2bf5f3f7a425b))


### Miscellaneous Chores

* **i18n:** update translations (#54) ([846f9eb](https://github.com/swan-io/swan-partner-frontend/commit/846f9eb81abaafbce0dbd79c02638013d38e9da4))
* **i18n:** update translations from localazy ([846f9eb](https://github.com/swan-io/swan-partner-frontend/commit/846f9eb81abaafbce0dbd79c02638013d38e9da4))

## [1.46.1](https://github.com/swan-io/swan-partner-frontend/compare/v1.46.0...v1.46.1) (2026-11-06)


### Bug Fixes

* **banking:** align re-KYC UBO validation with the backend and explain finalize rejections (FRONT-2341) (#46) ([9c57556](https://github.com/swan-io/swan-partner-frontend/commit/9c57556deec533e341c1dbd607246aeff85cb606))
* **deps:** patch high vulnerabilities in nanoid, ws and docs toolchain (FRONT-2344) (#38) ([ad857d8](https://github.com/swan-io/swan-partner-frontend/commit/ad857d889273af5ab1de6c3141ec2f8427889efd))


### Miscellaneous Chores

* **i18n:** update translations (#40) ([54f07ed](https://github.com/swan-io/swan-partner-frontend/commit/54f07ed3492a79d72f5766c5fc899989331767be))
* **i18n:** update translations from localazy ([54f07ed](https://github.com/swan-io/swan-partner-frontend/commit/54f07ed3492a79d72f5766c5fc899989331767be))


### Continuous Integration

* **ENP-6739:** add the hotfix lane workflow (#41) (6f6d9dd)
* repin reusable-workflows to v5.1.0 (#43) (908a7fa)

## [1.46.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.45.0...v1.46.0) (2026-11-03)


### Features

* **banking:** default transaction list to the last 3 months (FRONT-2328) (#31) ([b414415](https://github.com/swan-io/swan-partner-frontend/commit/b4144152bccf52d9e7c3b3f43e4fca519d850c7e))


### Bug Fixes

* **banking:** don't send a search below 3 characters (FRONT-2329) (#28) ([b3a1d77](https://github.com/swan-io/swan-partner-frontend/commit/b3a1d77286b7804c42325fad2746f0fe5122ad29))


### Continuous Integration

* repin reusable-workflows to v4.3.2 (#32) (2ccb526)
* repin reusable-workflows to v4.3.3 (#33) (dd9f4eb)
* repin reusable-workflows to v5.0.0 (#35) (09ac063)

## [1.45.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.44.1...v1.45.0) (2026-11-02)


### Features

* **onboarding:** send projectId in publicCompanyInfoRegistryData query (FRONT-2332) (#22) ([615099d](https://github.com/swan-io/swan-partner-frontend/commit/615099d5768044531d3e96957834b5e79bc3281a))


### Miscellaneous Chores

* declare sibling repos for Claude Code and keep AGENTS.md private (2e661e6)
* declare sibling repos for Claude Code and keep AGENTS.md private FRONT-2225 (#21) (2e661e6)
* **i18n:** update translations (#23) ([1f4a34d](https://github.com/swan-io/swan-partner-frontend/commit/1f4a34d7f154131737b4f0ca45c68c385f26b549))
* **i18n:** update translations from localazy ([1f4a34d](https://github.com/swan-io/swan-partner-frontend/commit/1f4a34d7f154131737b4f0ca45c68c385f26b549))


### Continuous Integration

* repin reusable-workflows to v4.1.2 (#18) ([82193e7](https://github.com/swan-io/swan-partner-frontend/commit/82193e7fcc8d17a855c506c15ea6214cb8355e5a))
* repin reusable-workflows to v4.1.3 (#20) (b3d4f25)

## [1.44.1](https://github.com/swan-io/swan-partner-frontend/compare/v1.44.0...v1.44.1) (2026-10-29)


### Bug Fixes

* **onboarding:** improve postal code validation for company flow (#17) ([94a30c6](https://github.com/swan-io/swan-partner-frontend/commit/94a30c65cfcea81c76e84fc3a23ea5a4e85295cb))
* **onboarding:** show invalid server errors on onboarding fields (FRONT-2324) (#9) ([671166e](https://github.com/swan-io/swan-partner-frontend/commit/671166e86244b9145797b390361bca44cec94699))
* show error screen when finalizeVerificationRenewal returns a rejection (FRONT-2330) (#16) ([5e00304](https://github.com/swan-io/swan-partner-frontend/commit/5e003043571281b90a20e6c8e5522a3f05e369b4))


### Miscellaneous Chores

* **i18n:** update translations (#12) ([9ee6676](https://github.com/swan-io/swan-partner-frontend/commit/9ee6676469fa9eb944d8ba0784846f5463cb5898))
* **i18n:** update translations from localazy ([9ee6676](https://github.com/swan-io/swan-partner-frontend/commit/9ee6676469fa9eb944d8ba0784846f5463cb5898))
* **release:** show chore and ci commits in release notes (#13) ([8a695f9](https://github.com/swan-io/swan-partner-frontend/commit/8a695f9d99c122912cf539316820246515f94632))


### Continuous Integration

* **release:** run e2e suite against preprod after rollout (#14) (13a4a5e)

## [1.44.0](https://github.com/swan-io/swan-partner-frontend/compare/v1.43.3...v1.44.0) (2026-10-28)


### Features

* **account:** handle canmanagebeneficiaries permission error #ACC-2300 (#3) ([de1013f](https://github.com/swan-io/swan-partner-frontend/commit/de1013f73088c9824f45f2298126bd9a9132ce7a))
