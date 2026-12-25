#!/bin/bash
# What an agent's machine (agents.py) can reach: the web, and this server's farm on its one port. Not the rest of this
# server, another machine, or anything on a private network. Run at every start of the service (raea-host.service).
set -euo pipefail
net=raea-agents bridge=raea-agents0 farm=8092
docker network inspect $net > /dev/null 2>&1 || docker network create --subnet 172.30.0.0/16 --gateway 172.30.0.1 \
  -o com.docker.network.bridge.name=$bridge -o com.docker.network.bridge.enable_icc=false $net > /dev/null
# docker's own resolver is on the container's loopback, which a virtual machine doesn't share
printf 'nameserver 1.1.1.1\nnameserver 8.8.8.8\n' > /etc/raea-agent-resolv.conf
rules() {  # rules CHAIN FROM: the chain made anew, and FROM sends what an agent's machine sends through it
  iptables -w -N "$1" 2> /dev/null || iptables -w -F "$1"
  iptables -w -C "$2" -i $bridge -j "$1" 2> /dev/null || iptables -w -I "$2" -i $bridge -j "$1"
}
rules RAEA-AGENT-IN INPUT
iptables -w -A RAEA-AGENT-IN -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
iptables -w -A RAEA-AGENT-IN -d 172.30.0.1 -p tcp --dport $farm -j ACCEPT
iptables -w -A RAEA-AGENT-IN -j DROP
rules RAEA-AGENT-OUT DOCKER-USER
iptables -w -A RAEA-AGENT-OUT -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
for private in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 169.254.0.0/16 100.64.0.0/10; do iptables -w -A RAEA-AGENT-OUT -d $private -j DROP; done
iptables -w -A RAEA-AGENT-OUT -j RETURN
