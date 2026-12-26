// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package messaging

import (
	"fmt"
	"net/url"
	"strings"

	"github.com/absmach/magistrala/pkg/errors"
)

const (
	MsgTopicPrefix     = 'm'
	ChannelTopicPrefix = 'c'
)

var (
	// MQTT wildcards are the canonical wildcard characters.
	mqttWildcards        = "+#"
	brokerWildcards      = "*>"
	subtopicInvalidChars = " "
	subtopicSep          = "/"

	ErrMalformedTopic    = errors.New("malformed topic")
	ErrMalformedSubtopic = errors.New("malformed subtopic")
)

type TopicType uint8

const (
	InvalidType TopicType = iota
	MessageType
	HealthType
)

func ParsePublishTopic(topic string) (workspaceID, chanID, subtopic string, topicType TopicType, err error) {
	workspaceID, chanID, subtopic, topicType, err = ParseTopic(topic)
	if err != nil {
		return "", "", "", InvalidType, err
	}
	subtopic, err = ParsePublishSubtopic(subtopic)
	if err != nil {
		return "", "", "", InvalidType, errors.Wrap(ErrMalformedTopic, err)
	}

	return workspaceID, chanID, subtopic, topicType, nil
}

func ParsePublishSubtopic(subtopic string) (parseSubTopic string, err error) {
	if subtopic == "" {
		return subtopic, nil
	}

	subtopic, err = formatSubtopic(subtopic)
	if err != nil {
		return "", errors.Wrap(ErrMalformedSubtopic, err)
	}

	if strings.ContainsAny(subtopic, subtopicInvalidChars+mqttWildcards+brokerWildcards) {
		return "", ErrMalformedSubtopic
	}

	if strings.Contains(subtopic, "//") {
		return "", ErrMalformedSubtopic
	}

	return subtopic, nil
}

// ParseSubscribeTopic parses a subscription filter literally. An MQTT shared
// subscription must be unwrapped with SplitSharedFilter first, by a caller that
// knows the filter is MQTT.
func ParseSubscribeTopic(topic string) (workspaceID string, chanID string, subtopic string, topicType TopicType, err error) {
	workspaceID, chanID, subtopic, topicType, err = ParseTopic(topic)
	if err != nil {
		return "", "", "", InvalidType, err
	}
	subtopic, err = ParseSubscribeSubtopic(subtopic)
	if err != nil {
		return "", "", "", InvalidType, errors.Wrap(ErrMalformedTopic, err)
	}

	return workspaceID, chanID, subtopic, topicType, nil
}

// sharePrefix marks an MQTT 5 shared subscription: $share/<group>/<filter>.
const sharePrefix = "$share/"

// SplitSharedFilter splits a shared subscription into its "$share/<group>/"
// prefix and the filter it applies to, so the filter is authorized and
// resolved exactly like a plain subscription. Other topics are returned
// unchanged with an empty prefix.
func SplitSharedFilter(topic string) (prefix, filter string, err error) {
	rest, ok := strings.CutPrefix(topic, sharePrefix)
	if !ok {
		return "", topic, nil
	}
	group, filter, ok := strings.Cut(rest, "/")
	if !ok || group == "" || filter == "" || strings.ContainsAny(group, mqttWildcards) {
		return "", "", ErrMalformedTopic
	}
	return sharePrefix + group + "/", filter, nil
}

func ParseSubscribeSubtopic(subtopic string) (parseSubTopic string, err error) {
	if subtopic == "" {
		return "", nil
	}

	subtopic, err = formatSubtopic(subtopic)
	if err != nil {
		return "", errors.Wrap(ErrMalformedSubtopic, err)
	}

	if strings.ContainsAny(subtopic, subtopicInvalidChars+brokerWildcards) {
		return "", ErrMalformedSubtopic
	}

	if strings.Contains(subtopic, "//") {
		return "", ErrMalformedSubtopic
	}

	for _, elem := range strings.Split(subtopic, subtopicSep) {
		if len(elem) > 1 && strings.ContainsAny(elem, mqttWildcards) {
			return "", ErrMalformedSubtopic
		}
	}
	return subtopic, nil
}

func formatSubtopic(subtopic string) (string, error) {
	subtopic, err := url.PathUnescape(subtopic)
	if err != nil {
		return "", err
	}
	subtopic = strings.TrimPrefix(subtopic, "/")
	subtopic = strings.TrimSuffix(subtopic, "/")
	subtopic = strings.TrimSpace(subtopic)
	return subtopic, nil
}

func EncodeTopic(workspaceID string, channelID string, subtopic string) string {
	return fmt.Sprintf("%s/%s", string(MsgTopicPrefix), EncodeTopicSuffix(workspaceID, channelID, subtopic))
}

func EncodeTopicSuffix(workspaceID string, channelID string, subtopic string) string {
	subject := fmt.Sprintf("%s/%s/%s", workspaceID, string(ChannelTopicPrefix), channelID)
	if subtopic != "" {
		subject = fmt.Sprintf("%s/%s", subject, subtopic)
	}
	return subject
}

func EncodeMessageTopic(m *Message) string {
	return EncodeTopicSuffix(m.GetWorkspace(), m.GetChannel(), m.GetSubtopic())
}

func EncodeMessageMQTTTopic(m *Message) string {
	return EncodeTopic(m.GetWorkspace(), m.GetChannel(), m.GetSubtopic())
}

// ParseTopic parses a messaging topic string and returns the workspace ID, channel ID, and subtopic.
// Supported formats (leading '/' optional):
//
//	m/<workspace_id>/c/<channel_id>[/<subtopic>]
//	hc/<workspace_id>
//
// This is an optimized version with no regex and minimal allocations.
func ParseTopic(topic string) (workspaceID, chanID, subtopic string, topicType TopicType, err error) {
	start := 0
	n := len(topic)
	if n > 0 && topic[0] == '/' {
		start = 1
	}
	if n <= start {
		return "", "", "", InvalidType, ErrMalformedTopic
	}

	// Healthcheck: "hc/<workspace_id>"
	// Check first because it's shortest and avoids extra work.
	if n > start+3 && topic[start:start+2] == HealthTopicPrefix {
		if n == start+3 {
			// "hc/" with no workspace
			return "", "", "", InvalidType, ErrMalformedTopic
		}
		// Workspace is the remainder; ensure no extra '/'
		workspaceID = topic[start+3:]
		for i := start + 3; i < n; i++ {
			if topic[i] == '/' {
				return "", "", "", InvalidType, ErrMalformedTopic
			}
		}
		return workspaceID, "", "", HealthType, nil
	}

	// Messaging: "m/<workspace_id>/c/<channel_id>[/<subtopic>]"
	// length check - minimum: "m/<workspace_id>/c/" = 5 characters if ignore <workspace_id> and in this case start will be 0
	// length check - minimum: "/m/<workspace_id>/c/" = 6 characters if ignore <workspace_id> and in this case start will be 1
	if n < start+5 {
		return "", "", "", InvalidType, ErrMalformedTopic
	}
	if topic[start] != MsgTopicPrefix || topic[start+1] != '/' {
		return "", "", "", InvalidType, ErrMalformedTopic
	}
	pos := start + 2

	// Find "/c/" to locate workspace ID
	cPos := -1
	for i := pos; i <= n-3; i++ {
		if topic[i] == '/' && topic[i+1] == ChannelTopicPrefix && topic[i+2] == '/' {
			cPos = i - pos
			break
		}
	}
	if cPos == -1 || cPos == 0 {
		return "", "", "", InvalidType, ErrMalformedTopic
	}
	workspaceID = topic[pos : pos+cPos]
	// skip "/c/"
	pos = pos + cPos + 3

	// Ensure channel exists
	if pos >= n {
		return "", "", "", InvalidType, ErrMalformedTopic
	}

	// Find '/' after channelID
	nextSlash := -1
	for i := pos; i < n; i++ {
		if topic[i] == '/' {
			nextSlash = i - pos
			break
		}
	}

	if nextSlash == -1 {
		chanID = topic[pos:]
	} else {
		chanID = topic[pos : pos+nextSlash]
		subtopic = topic[pos+nextSlash+1:]
	}

	if len(chanID) == 0 {
		return "", "", "", InvalidType, ErrMalformedTopic
	}

	return workspaceID, chanID, subtopic, MessageType, nil
}
